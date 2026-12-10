"""Routes for conversations and their messages."""

import uuid
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload

from app.config import Settings
from app.db.models import Conversation, Message, MessageRole, User
from app.providers import ChatMessage, ChatProvider, ProviderError
from app.schemas import (
    MAX_TITLE_LENGTH,
    ConversationCreate,
    ConversationDetail,
    ConversationSummary,
    MessageCreate,
    MessageExchange,
    MessageRead,
)

router = APIRouter(prefix="/conversations", tags=["conversations"])


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """Open a database session for one request."""
    factory: async_sessionmaker[AsyncSession] = request.app.state.session_factory
    async with factory() as session:
        yield session


def get_provider(request: Request) -> ChatProvider:
    """Return the chat provider chosen at startup."""
    provider: ChatProvider = request.app.state.provider
    return provider


async def get_local_user_id(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> uuid.UUID:
    """Find the local user created by the first migration.

    The user is looked up by the display name in ERECALL_LOCAL_USER_NAME.
    """
    settings: Settings = request.app.state.settings
    user_id = await session.scalar(
        select(User.id)
        .where(User.display_name == settings.local_user_name)
        .order_by(User.created_at)
        .limit(1)
    )
    if user_id is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="The local user was not found. Run the database migrations.",
        )
    return user_id


SessionDep = Annotated[AsyncSession, Depends(get_session)]
ProviderDep = Annotated[ChatProvider, Depends(get_provider)]
LocalUserDep = Annotated[uuid.UUID, Depends(get_local_user_id)]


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


@router.post(
    "/{conversation_id}/messages",
    status_code=status.HTTP_201_CREATED,
    response_model=MessageExchange,
    responses={502: {"description": "The language model provider failed."}},
)
async def send_message(
    conversation_id: uuid.UUID,
    body: MessageCreate,
    session: SessionDep,
    user_id: LocalUserDep,
    provider: ProviderDep,
) -> MessageExchange:
    """Store the user message, ask the provider for a reply, and store the reply.

    The user message is saved before the provider is called, so it is kept even
    when the provider fails.
    """
    conversation = await _load_conversation(session, conversation_id, user_id)

    user_message = Message(
        conversation_id=conversation.id, role=MessageRole.USER.value, content=body.content
    )
    session.add(user_message)
    if conversation.title is None:
        conversation.title = body.content[:MAX_TITLE_LENGTH]
    conversation.messages.append(user_message)
    await session.commit()

    history = [
        ChatMessage(role="user" if m.role == MessageRole.USER else "assistant", content=m.content)
        for m in conversation.messages
    ]
    try:
        reply = await provider.reply(history)
    except ProviderError as error:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(error)) from None

    assistant_message = Message(
        conversation_id=conversation.id,
        role=MessageRole.ASSISTANT.value,
        content=reply.content,
        model_name=reply.model,
    )
    session.add(assistant_message)
    conversation.messages.append(assistant_message)
    await session.commit()

    return MessageExchange(
        user_message=MessageRead.model_validate(user_message),
        assistant_message=MessageRead.model_validate(assistant_message),
    )
