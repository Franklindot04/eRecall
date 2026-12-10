"""Request and response models for the API."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, StringConstraints

MAX_MESSAGE_LENGTH = 8000
MAX_TITLE_LENGTH = 200

MessageText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_MESSAGE_LENGTH)
]
TitleText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_TITLE_LENGTH)
]


class ConversationCreate(BaseModel):
    """Body for creating a conversation."""

    model_config = ConfigDict(extra="forbid")

    title: TitleText | None = None


class MessageCreate(BaseModel):
    """Body for sending a message."""

    model_config = ConfigDict(extra="forbid")

    content: MessageText


class MessageRead(BaseModel):
    """A stored message."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    role: Literal["user", "assistant"]
    content: str
    model_name: str | None
    created_at: datetime


class ConversationSummary(BaseModel):
    """A conversation without its messages."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str | None
    created_at: datetime
    updated_at: datetime


class ConversationDetail(ConversationSummary):
    """A conversation with its messages, oldest first."""

    messages: list[MessageRead]


class MemoryUsed(BaseModel):
    """A memory that was sent to the chat provider with a message."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    type: Literal["fact", "preference", "event", "goal"]
    content: str


class MessageExchange(BaseModel):
    """The stored user message, the assistant reply, and the memories used for it."""

    user_message: MessageRead
    assistant_message: MessageRead
    memories_used: list[MemoryUsed] = []


class MemoryRead(BaseModel):
    """A stored memory, with the message and conversation it came from."""

    id: uuid.UUID
    type: Literal["fact", "preference", "event", "goal"]
    content: str
    confidence: float
    status: Literal["active", "archived"]
    created_at: datetime
    source_message_id: uuid.UUID
    conversation_id: uuid.UUID
