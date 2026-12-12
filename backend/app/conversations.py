"""Routes for conversations and their messages."""

import asyncio
import json
import logging
import time
import uuid
from collections.abc import AsyncIterator
from contextlib import suppress
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload
from starlette.background import BackgroundTask

from app.chat import draft_system_message
from app.config import Settings
from app.db.models import Conversation, Memory, Message, MessageRole, User
from app.dependencies import (
    CurrentUserDep,
    CurrentUserIdDep,
    EmbedderDep,
    MemoryExtractorDep,
    MemoryReconcilerDep,
    ProviderDep,
    SessionDep,
    SettingsDep,
    VectorStoreDep,
)
from app.embeddings import EmbeddingProvider
from app.memory import (
    MemoryExtractor,
    MemoryReconciler,
    extract_memories_for_message,
    memory_system_message,
    retrieve_memories,
)
from app.observability.metrics import memories_used, replies_sent, reply_duration, tracer
from app.profile import name_or_none
from app.providers import ChatMessage, ChatProvider, ChatStream, ProviderError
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
from app.vectors import VectorStore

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
    session: SessionDep, user_id: CurrentUserIdDep, body: ConversationCreate | None = None
) -> Conversation:
    """Create a conversation for the current user."""
    conversation = Conversation(user_id=user_id, title=body.title if body else None)
    session.add(conversation)
    await session.commit()
    return conversation


@router.get("", response_model=list[ConversationSummary])
async def list_conversations(session: SessionDep, user_id: CurrentUserIdDep) -> list[Conversation]:
    """List the current user's conversations by last activity, newest first.

    Sending a message sets a conversation's ``updated_at``, so the conversation
    used last comes first.
    """
    result = await session.scalars(
        select(Conversation)
        .where(Conversation.user_id == user_id)
        .order_by(Conversation.updated_at.desc(), Conversation.created_at.desc())
    )
    return list(result)


@router.get("/{conversation_id}", response_model=ConversationDetail)
async def get_conversation(
    conversation_id: uuid.UUID, session: SessionDep, user_id: CurrentUserIdDep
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
    user_id: CurrentUserIdDep,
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


async def _prepare_reply(
    *,
    session: AsyncSession,
    conversation: Conversation,
    user_message: Message,
    user_id: uuid.UUID,
    embedder: EmbeddingProvider,
    vector_store: VectorStore,
    settings: Settings,
    use_memories: bool,
) -> tuple[list[Memory], list[ChatMessage]]:
    """Find the memories for a user message and build what the provider is sent.

    The provider gets, in order: the draft instruction, ending with one line
    that gives the user's name when a name is set, the related memories as one
    system message when there are any, and the conversation. Neither system
    message is stored. Without `use_memories` (guests), no memories are looked up.
    """
    memories: list[Memory] = []
    if use_memories:
        memories = await retrieve_memories(
            session,
            embedder,
            vector_store,
            user_id,
            user_message.content,
            limit=settings.retrieval_limit,
            min_similarity=settings.retrieval_min_similarity,
            every_reply_limit=settings.every_reply_limit,
        )
    user = await session.get(User, user_id)
    display_name = name_or_none(user, settings.local_user_name) if user else None
    history = [draft_system_message(display_name)]
    if memories:
        history.append(memory_system_message(memories))
    history += [
        ChatMessage(role="user" if m.role == MessageRole.USER else "assistant", content=m.content)
        for m in conversation.messages
    ]
    return memories, history


async def _store_reply(
    session: AsyncSession,
    conversation: Conversation,
    content: str,
    model: str,
    *,
    stopped: bool = False,
) -> Message:
    """Store an assistant reply and set the conversation's ``updated_at``."""
    assistant_message = Message(
        conversation_id=conversation.id,
        role=MessageRole.ASSISTANT.value,
        content=content,
        model_name=model,
        stopped=stopped,
    )
    session.add(assistant_message)
    conversation.messages.append(assistant_message)
    conversation.updated_at = datetime.now(UTC)
    await session.commit()
    return assistant_message


def _count_reply(started: float, memories: list[Memory]) -> None:
    """Count a stored reply, with its duration and the number of memories used."""
    replies_sent.add(1)
    reply_duration.record(time.perf_counter() - started)
    memories_used.record(len(memories))


async def _reply_to_user_message(
    *,
    conversation: Conversation,
    user_message: Message,
    success_status: int,
    request: Request,
    background_tasks: BackgroundTasks,
    session: AsyncSession,
    user: User,
    provider: ProviderDep,
    extractor: MemoryExtractorDep,
    reconciler: MemoryReconcilerDep,
    embedder: EmbedderDep,
    vector_store: VectorStoreDep,
    settings: SettingsDep,
) -> MessageExchange:
    """Ask the provider for a reply to a stored user message, and store the reply.

    Used by both sending a message and asking again for a reply. What the
    provider is sent comes from `_prepare_reply`. When the provider fails,
    nothing new is stored and the response is 502. Once the reply is stored,
    the conversation's ``updated_at`` is set and memory extraction for the user
    message is scheduled to run after the response is sent, with its own
    database session. The response never waits for it.

    The work runs inside a "chat.reply" span that records the number of
    messages and memories sent, the model and the status code. A sent reply is
    counted, with its duration and the number of memories used.

    Guests get no memories: none are looked up and none are extracted.
    """
    if user.is_guest:
        extractor = None
    with tracer.start_as_current_span(
        "chat.reply", record_exception=False, set_status_on_exception=False
    ) as span:
        started = time.perf_counter()
        memories, history = await _prepare_reply(
            session=session,
            conversation=conversation,
            user_message=user_message,
            user_id=user.id,
            embedder=embedder,
            vector_store=vector_store,
            settings=settings,
            use_memories=not user.is_guest,
        )
        span.set_attribute("erecall.messages", len(history))
        span.set_attribute("erecall.memories_used", len(memories))
        try:
            reply = await provider.reply(history)
        except ProviderError as error:
            span.set_attribute("http.response.status_code", status.HTTP_502_BAD_GATEWAY)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY, detail=str(error)
            ) from None

        assistant_message = await _store_reply(session, conversation, reply.content, reply.model)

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

        span.set_attribute("http.response.status_code", success_status)
        span.set_attribute("gen_ai.response.model", reply.model)
        _count_reply(started, memories)
        return MessageExchange(
            user_message=MessageRead.model_validate(user_message),
            assistant_message=MessageRead.model_validate(assistant_message),
            memories_used=[MemoryUsed.model_validate(memory) for memory in memories],
        )


async def _store_user_message(
    session: AsyncSession, conversation: Conversation, content: str
) -> Message:
    """Store a user message, title an untitled conversation and set its ``updated_at``."""
    user_message = Message(
        conversation_id=conversation.id, role=MessageRole.USER.value, content=content
    )
    session.add(user_message)
    if conversation.title is None:
        conversation.title = content[:MAX_TITLE_LENGTH]
    conversation.messages.append(user_message)
    conversation.updated_at = datetime.now(UTC)
    await session.commit()
    return user_message


def _unanswered_message(conversation: Conversation) -> Message:
    """The last message, when it is a user message without a reply. Otherwise 409."""
    if not conversation.messages or conversation.messages[-1].role != MessageRole.USER:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="There is no unanswered message to reply to.",
        )
    return conversation.messages[-1]


@router.post(
    "/{conversation_id}/messages",
    status_code=status.HTTP_201_CREATED,
    response_model=MessageExchange,
    responses={
        429: {"description": "A guest reached the daily message limit."},
        502: {"description": "The language model provider failed."},
    },
)
async def send_message(
    conversation_id: uuid.UUID,
    body: MessageCreate,
    request: Request,
    background_tasks: BackgroundTasks,
    session: SessionDep,
    user: CurrentUserDep,
    provider: ProviderDep,
    extractor: MemoryExtractorDep,
    reconciler: MemoryReconcilerDep,
    embedder: EmbedderDep,
    vector_store: VectorStoreDep,
    settings: SettingsDep,
) -> MessageExchange:
    """Store the user message, then ask the provider for a reply and store it.

    The user message is saved, and sets the conversation's ``updated_at``,
    before the provider is called, so it is kept even when the provider fails.
    A failed reply can be asked for again with ``POST /{conversation_id}/reply``,
    which does not store the message a second time.
    """
    await _check_guest_limit(session, user, settings)
    conversation = await _load_conversation(session, conversation_id, user.id)
    user_message = await _store_user_message(session, conversation, body.content)

    return await _reply_to_user_message(
        conversation=conversation,
        user_message=user_message,
        success_status=status.HTTP_201_CREATED,
        request=request,
        background_tasks=background_tasks,
        session=session,
        user=user,
        provider=provider,
        extractor=extractor,
        reconciler=reconciler,
        embedder=embedder,
        vector_store=vector_store,
        settings=settings,
    )


@router.post(
    "/{conversation_id}/reply",
    status_code=status.HTTP_200_OK,
    response_model=MessageExchange,
    responses={
        404: {"description": "Conversation not found."},
        409: {"description": "The last message is not an unanswered user message."},
        502: {"description": "The language model provider failed."},
    },
)
async def request_reply(
    conversation_id: uuid.UUID,
    request: Request,
    background_tasks: BackgroundTasks,
    session: SessionDep,
    user: CurrentUserDep,
    provider: ProviderDep,
    extractor: MemoryExtractorDep,
    reconciler: MemoryReconcilerDep,
    embedder: EmbedderDep,
    vector_store: VectorStoreDep,
    settings: SettingsDep,
) -> MessageExchange:
    """Ask again for a reply to the last message, when it is a user message without one.

    This is how a failed reply is retried: the user message is already stored,
    so nothing but the reply is added. Returns 409 when the conversation has no
    messages or its last message is already a reply.
    """
    conversation = await _load_conversation(session, conversation_id, user.id)
    user_message = _unanswered_message(conversation)

    return await _reply_to_user_message(
        conversation=conversation,
        user_message=user_message,
        success_status=status.HTTP_200_OK,
        request=request,
        background_tasks=background_tasks,
        session=session,
        user=user,
        provider=provider,
        extractor=extractor,
        reconciler=reconciler,
        embedder=embedder,
        vector_store=vector_store,
        settings=settings,
    )


GUEST_WINDOW = timedelta(hours=24)


async def _check_guest_limit(session: AsyncSession, user: User, settings: Settings) -> None:
    """Answer 429 when a guest has sent ERECALL_GUEST_DAILY_MESSAGES in the last 24 hours.

    Signed-in users have no limit. Asking again for a reply sends no new message,
    so it is not counted.
    """
    if not user.is_guest:
        return
    since = datetime.now(UTC) - GUEST_WINDOW
    sent = await session.scalar(
        select(func.count())
        .select_from(Message)
        .join(Conversation, Message.conversation_id == Conversation.id)
        .where(
            Conversation.user_id == user.id,
            Message.role == MessageRole.USER.value,
            Message.created_at > since,
        )
    )
    limit = settings.guest_daily_messages
    if (sent or 0) >= limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"Guests can send {limit} messages a day, and you have reached the limit. "
                "Sign in to keep chatting."
            ),
        )


# Streamed replies

STREAM_FAILED = "The reply could not be finished."


@dataclass(frozen=True, slots=True)
class StreamEvent:
    """One server-sent event: its name and its JSON data."""

    name: str
    data: dict[str, Any]

    def encode(self) -> str:
        return f"event: {self.name}\ndata: {json.dumps(self.data, separators=(',', ':'))}\n\n"


def _error_event(message: str) -> StreamEvent:
    # The user message is stored before the stream starts, so it is always kept.
    return StreamEvent("error", {"message": message, "user_message_kept": True})


async def _read_until_stopped(
    stream: ChatStream,
    parts: list[str],
    events: asyncio.Queue[StreamEvent | None],
    stop: asyncio.Event,
) -> bool:
    """Read the stream into `parts`, sending each piece as a "delta" event.

    Returns False when the stream ended, and True when `stop` was set first;
    reading then ends where it was. A provider failure raises ProviderError.
    """

    async def read() -> None:
        async for piece in stream:
            parts.append(piece)
            events.put_nowait(StreamEvent("delta", {"text": piece}))

    reader = asyncio.create_task(read())
    stopper = asyncio.create_task(stop.wait())
    try:
        await asyncio.wait({reader, stopper}, return_when=asyncio.FIRST_COMPLETED)
    except BaseException:
        reader.cancel()
        raise
    finally:
        stopper.cancel()
    if reader.done():
        reader.result()
        return False
    reader.cancel()
    with suppress(asyncio.CancelledError, ProviderError):
        await reader
    return True


async def _write_streamed_reply(
    *,
    session_factory: async_sessionmaker[AsyncSession],
    conversation_id: uuid.UUID,
    user_message_id: uuid.UUID,
    user_id: uuid.UUID,
    provider: ChatProvider,
    extractor: MemoryExtractor | None,
    reconciler: MemoryReconciler,
    embedder: EmbeddingProvider,
    vector_store: VectorStore,
    settings: Settings,
    use_memories: bool,
    events: asyncio.Queue[StreamEvent | None],
    stop: asyncio.Event,
) -> None:
    """Write a streamed reply to a stored user message, putting its events on `events`.

    Runs as its own task with its own database session, so it can finish when
    the client goes away. The events are "memories", one "delta" per piece,
    then "done" with the stored reply or "error". `None` always comes last.

    When `stop` is set while the reply is being written, the text so far is
    stored with ``stopped`` set and memory extraction is skipped; when nothing
    was written yet, nothing is stored. A provider failure stores nothing.
    Retrieval, the instruction, ``updated_at``, the "chat.reply" span and the
    reply metrics are the same as for a reply that is not streamed. Memory
    extraction runs after "done", in this task. Without `use_memories` (guests),
    no memories are looked up or extracted.
    """
    if not use_memories:
        extractor = None
    stored = False
    stopped = False
    try:
        with tracer.start_as_current_span(
            "chat.reply", record_exception=False, set_status_on_exception=False
        ) as span:
            span.set_attribute("erecall.streamed", True)
            started = time.perf_counter()
            async with session_factory() as session:
                conversation = await _load_conversation(session, conversation_id, user_id)
                user_message = next(m for m in conversation.messages if m.id == user_message_id)
                memories, history = await _prepare_reply(
                    session=session,
                    conversation=conversation,
                    user_message=user_message,
                    user_id=user_id,
                    embedder=embedder,
                    vector_store=vector_store,
                    settings=settings,
                    use_memories=use_memories,
                )
                span.set_attribute("erecall.messages", len(history))
                span.set_attribute("erecall.memories_used", len(memories))
                events.put_nowait(
                    StreamEvent(
                        "memories",
                        {
                            "memories": [
                                MemoryUsed.model_validate(m).model_dump(mode="json")
                                for m in memories
                            ]
                        },
                    )
                )

                parts: list[str] = []
                if stop.is_set():
                    stopped = True
                else:
                    stream = provider.stream(history)
                    try:
                        stopped = await _read_until_stopped(stream, parts, events, stop)
                    except ProviderError as error:
                        span.set_attribute("http.response.status_code", status.HTTP_502_BAD_GATEWAY)
                        events.put_nowait(_error_event(str(error)))
                        return
                    finally:
                        await stream.aclose()
                span.set_attribute("erecall.stopped", stopped)

                content = "".join(parts)
                if not content:
                    if not stopped:
                        events.put_nowait(
                            _error_event("The language model provider sent an empty reply.")
                        )
                    return

                assistant_message = await _store_reply(
                    session, conversation, content, stream.model, stopped=stopped
                )
                stored = True
                span.set_attribute("http.response.status_code", status.HTTP_200_OK)
                span.set_attribute("gen_ai.response.model", stream.model)
                _count_reply(started, memories)
                events.put_nowait(
                    StreamEvent(
                        "done",
                        {
                            "assistant_message": MessageRead.model_validate(
                                assistant_message
                            ).model_dump(mode="json")
                        },
                    )
                )

        if extractor is not None and not stopped:
            await extract_memories_for_message(
                session_factory,
                extractor,
                user_message_id,
                embedder,
                vector_store,
                reconciler,
                settings.memory_reconcile_min_similarity,
            )
    except Exception as error:
        logger.warning(
            "The streamed reply failed for conversation %s (%s)",
            conversation_id,
            type(error).__name__,
        )
        if not stored:
            events.put_nowait(_error_event(STREAM_FAILED))
    finally:
        events.put_nowait(None)


async def _event_lines(
    first: StreamEvent, events: asyncio.Queue[StreamEvent | None], stop: asyncio.Event
) -> AsyncIterator[str]:
    """The response body: the first event, then each event from the queue."""
    try:
        yield first.encode()
        while (event := await events.get()) is not None:
            yield event.encode()
    finally:
        # Ends early only when the client went away; then the reply stops.
        stop.set()


def _stream_reply(
    *,
    request: Request,
    conversation: Conversation,
    user_message: Message,
    user: User,
    provider: ChatProvider,
    extractor: MemoryExtractor | None,
    reconciler: MemoryReconciler,
    embedder: EmbeddingProvider,
    vector_store: VectorStore,
    settings: Settings,
) -> StreamingResponse:
    """Start writing the reply in its own task and stream its events.

    The first event, "start", holds the stored user message. When the response
    ends for any reason, `stop` is set; the task only looks at it while the
    reply is being written, so it matters only when the client went away.
    """
    events: asyncio.Queue[StreamEvent | None] = asyncio.Queue()
    stop = asyncio.Event()
    task = asyncio.create_task(
        _write_streamed_reply(
            session_factory=request.app.state.session_factory,
            conversation_id=conversation.id,
            user_message_id=user_message.id,
            user_id=user.id,
            provider=provider,
            extractor=extractor,
            reconciler=reconciler,
            embedder=embedder,
            vector_store=vector_store,
            settings=settings,
            use_memories=not user.is_guest,
            events=events,
            stop=stop,
        )
    )
    tasks: set[asyncio.Task[None]] = request.app.state.reply_tasks
    tasks.add(task)
    task.add_done_callback(tasks.discard)

    start = StreamEvent(
        "start", {"user_message": MessageRead.model_validate(user_message).model_dump(mode="json")}
    )
    return StreamingResponse(
        _event_lines(start, events, stop),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        background=BackgroundTask(stop.set),
    )


STREAM_RESPONSES: dict[int | str, dict[str, Any]] = {
    200: {
        "description": "Server-sent events: start, memories, delta (many), then done or error.",
        "content": {"text/event-stream": {}},
    },
    404: {"description": "Conversation not found."},
}


@router.post(
    "/{conversation_id}/messages/stream",
    response_class=StreamingResponse,
    responses={
        **STREAM_RESPONSES,
        429: {"description": "A guest reached the daily message limit."},
    },
)
async def send_message_stream(
    conversation_id: uuid.UUID,
    body: MessageCreate,
    request: Request,
    session: SessionDep,
    user: CurrentUserDep,
    provider: ProviderDep,
    extractor: MemoryExtractorDep,
    reconciler: MemoryReconcilerDep,
    embedder: EmbedderDep,
    vector_store: VectorStoreDep,
    settings: SettingsDep,
) -> StreamingResponse:
    """Store the user message, then stream the reply as server-sent events.

    The user message is stored as for ``POST /{conversation_id}/messages``,
    before the stream starts, so it is kept when the reply fails or stops.
    """
    await _check_guest_limit(session, user, settings)
    conversation = await _load_conversation(session, conversation_id, user.id)
    user_message = await _store_user_message(session, conversation, body.content)
    return _stream_reply(
        request=request,
        conversation=conversation,
        user_message=user_message,
        user=user,
        provider=provider,
        extractor=extractor,
        reconciler=reconciler,
        embedder=embedder,
        vector_store=vector_store,
        settings=settings,
    )


@router.post(
    "/{conversation_id}/reply/stream",
    response_class=StreamingResponse,
    responses={
        **STREAM_RESPONSES,
        409: {"description": "The last message is not an unanswered user message."},
    },
)
async def request_reply_stream(
    conversation_id: uuid.UUID,
    request: Request,
    session: SessionDep,
    user: CurrentUserDep,
    provider: ProviderDep,
    extractor: MemoryExtractorDep,
    reconciler: MemoryReconcilerDep,
    embedder: EmbedderDep,
    vector_store: VectorStoreDep,
    settings: SettingsDep,
) -> StreamingResponse:
    """Stream a reply to the last message, when it is a user message without one.

    The streamed form of ``POST /{conversation_id}/reply``: 409 when there is
    no unanswered message, and nothing but the reply is added.
    """
    conversation = await _load_conversation(session, conversation_id, user.id)
    user_message = _unanswered_message(conversation)
    return _stream_reply(
        request=request,
        conversation=conversation,
        user_message=user_message,
        user=user,
        provider=provider,
        extractor=extractor,
        reconciler=reconciler,
        embedder=embedder,
        vector_store=vector_store,
        settings=settings,
    )
