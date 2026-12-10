"""Routes for conversations and their messages."""

import logging
import time
import uuid

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.chat import draft_system_message
from app.db.models import Conversation, Memory, Message, MessageRole
from app.dependencies import (
    EmbedderDep,
    LocalUserDep,
    MemoryExtractorDep,
    MemoryReconcilerDep,
    ProviderDep,
    SessionDep,
    SettingsDep,
    VectorStoreDep,
)
from app.memory import (
    extract_memories_for_message,
    memory_system_message,
    retrieve_memories,
)
from app.observability.metrics import memories_used, replies_sent, reply_duration, tracer
from app.providers import ChatMessage, ProviderError
from app.schemas import (
    MAX_TITLE_LENGTH,
    ConversationCreate,
    ConversationDetail,
    ConversationSummary,
    MemoryUsed,
    MessageCreate,
    MessageExchange,
    MessageRead,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/conversations", tags=["conversations"])


async def _load_conversation(
    session: AsyncSession, conversation_id: uuid.UUID, user_id: uuid.UUID
) -> Conversation:
    conversation = await session.scalar(
        select(Conversation)
        .where(Conversation.id == conversation_id, Conversation.user_id == user_id)
        .options(selectinload(Conversation.messages))
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    return conversation


@router.post("", status_code=status.HTTP_201_CREATED, response_model=ConversationSummary)
async def create_conversation(
    session: SessionDep, user_id: LocalUserDep, body: ConversationCreate | None = None
) -> Conversation:
    """Create a conversation for the local user."""
    conversation = Conversation(user_id=user_id, title=body.title if body else None)
    session.add(conversation)
    await session.commit()
    return conversation


@router.get("", response_model=list[ConversationSummary])
async def list_conversations(session: SessionDep, user_id: LocalUserDep) -> list[Conversation]:
    """List the local user's conversations, newest first."""
    result = await session.scalars(
        select(Conversation)
        .where(Conversation.user_id == user_id)
        .order_by(Conversation.created_at.desc())
    )
    return list(result)


@router.get("/{conversation_id}", response_model=ConversationDetail)
async def get_conversation(
    conversation_id: uuid.UUID, session: SessionDep, user_id: LocalUserDep
) -> Conversation:
    """Return one conversation with its messages in order."""
    return await _load_conversation(session, conversation_id, user_id)


@router.delete(
    "/{conversation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses={404: {"description": "Conversation not found."}},
)
async def delete_conversation(
    conversation_id: uuid.UUID,
    session: SessionDep,
    user_id: LocalUserDep,
    vector_store: VectorStoreDep,
) -> Response:
    """Delete a conversation with its messages, their memories and the memories' vectors.

    The vector of each memory is removed from the vector store first, so a store
    kept outside PostgreSQL stays in step. The rows then go through the
    database cascades.
    """
    found = await session.scalar(
        select(Conversation.id).where(
            Conversation.id == conversation_id, Conversation.user_id == user_id
        )
    )
    if found is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")

    memory_ids = await session.scalars(
        select(Memory.id)
        .join(Message, Memory.source_message_id == Message.id)
        .where(Message.conversation_id == conversation_id, Memory.user_id == user_id)
    )
    for memory_id in memory_ids:
        try:
            await vector_store.delete(memory_id)
        except Exception as error:
            logger.warning(
                "Removing the vector failed for memory %s (%s)", memory_id, type(error).__name__
            )

    await session.execute(
        delete(Conversation).where(
            Conversation.id == conversation_id, Conversation.user_id == user_id
        )
    )
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{conversation_id}/messages",
    status_code=status.HTTP_201_CREATED,
    response_model=MessageExchange,
    responses={502: {"description": "The language model provider failed."}},
)
async def send_message(
    conversation_id: uuid.UUID,
    body: MessageCreate,
    request: Request,
    background_tasks: BackgroundTasks,
    session: SessionDep,
    user_id: LocalUserDep,
    provider: ProviderDep,
    extractor: MemoryExtractorDep,
    reconciler: MemoryReconcilerDep,
    embedder: EmbedderDep,
    vector_store: VectorStoreDep,
    settings: SettingsDep,
) -> MessageExchange:
    """Store the user message, ask the provider for a reply, and store the reply.

    The user message is saved before the provider is called, so it is kept even
    when the provider fails. The provider gets, in order: the draft
    instruction, the related memories as one system message when there are
    any, and the conversation. Neither system message is stored. Once the reply is
    stored, memory extraction for the user message is scheduled to run after the
    response is sent, with its own database session. The response never waits
    for it.

    The work runs inside a "chat.reply" span that records the number of
    messages and memories sent, the model and the status code. A sent reply is
    counted, with its duration and the number of memories used.
    """
    conversation = await _load_conversation(session, conversation_id, user_id)
    with tracer.start_as_current_span(
        "chat.reply", record_exception=False, set_status_on_exception=False
    ) as span:
        started = time.perf_counter()
        user_message = Message(
            conversation_id=conversation.id, role=MessageRole.USER.value, content=body.content
        )
        session.add(user_message)
        if conversation.title is None:
            conversation.title = body.content[:MAX_TITLE_LENGTH]
        conversation.messages.append(user_message)
        await session.commit()

        memories = await retrieve_memories(
            session,
            embedder,
            vector_store,
            user_id,
            body.content,
            limit=settings.retrieval_limit,
            min_similarity=settings.retrieval_min_similarity,
            every_reply_limit=settings.every_reply_limit,
        )
        history = [draft_system_message()]
        if memories:
            history.append(memory_system_message(memories))
        history += [
            ChatMessage(
                role="user" if m.role == MessageRole.USER else "assistant", content=m.content
            )
            for m in conversation.messages
        ]
        span.set_attribute("erecall.messages", len(history))
        span.set_attribute("erecall.memories_used", len(memories))
        try:
            reply = await provider.reply(history)
        except ProviderError as error:
            span.set_attribute("http.response.status_code", status.HTTP_502_BAD_GATEWAY)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY, detail=str(error)
            ) from None

        assistant_message = Message(
            conversation_id=conversation.id,
            role=MessageRole.ASSISTANT.value,
            content=reply.content,
            model_name=reply.model,
        )
        session.add(assistant_message)
        conversation.messages.append(assistant_message)
        await session.commit()

        if extractor is not None:
            background_tasks.add_task(
                extract_memories_for_message,
                request.app.state.session_factory,
                extractor,
                user_message.id,
                embedder,
                vector_store,
                reconciler,
                settings.memory_reconcile_min_similarity,
            )

        span.set_attribute("http.response.status_code", status.HTTP_201_CREATED)
        span.set_attribute("gen_ai.response.model", reply.model)
        replies_sent.add(1)
        reply_duration.record(time.perf_counter() - started)
        memories_used.record(len(memories))
        return MessageExchange(
            user_message=MessageRead.model_validate(user_message),
            assistant_message=MessageRead.model_validate(assistant_message),
            memories_used=[MemoryUsed.model_validate(memory) for memory in memories],
        )
