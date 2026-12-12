"""Request and response models for the API."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    StrictBool,
    StringConstraints,
    model_validator,
)

from app.db.models import MAX_MEMORY_LENGTH
from app.names import clean_display_name

MAX_MESSAGE_LENGTH = 8000
MAX_TITLE_LENGTH = 200

MessageText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_MESSAGE_LENGTH)
]
MemoryText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_MEMORY_LENGTH)
]
MemoryTypeName = Literal["fact", "preference", "event", "goal"]
MemoryStatusName = Literal["active", "archived"]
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
    stopped: bool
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
    applies_to_every_reply: bool


class MessageExchange(BaseModel):
    """The stored user message, the assistant reply, and the memories used for it."""

    user_message: MessageRead
    assistant_message: MessageRead
    memories_used: list[MemoryUsed] = []


class MemoryRead(BaseModel):
    """A stored memory, with the message and conversation it came from."""

    id: uuid.UUID
    type: MemoryTypeName
    content: str
    confidence: float
    status: MemoryStatusName
    edited: bool
    applies_to_every_reply: bool
    created_at: datetime
    updated_at: datetime
    source_message_id: uuid.UUID
    conversation_id: uuid.UUID
    conversation_title: str | None


class MemoryUpdate(BaseModel):
    """Body for changing a memory. Send at least one field."""

    model_config = ConfigDict(extra="forbid")

    content: MemoryText | None = None
    type: MemoryTypeName | None = None
    status: MemoryStatusName | None = None
    applies_to_every_reply: StrictBool | None = None

    @model_validator(mode="after")
    def at_least_one_field(self) -> MemoryUpdate:
        """Reject an empty body and explicit nulls."""
        if not self.model_fields_set:
            raise ValueError("Send content, type, status or applies_to_every_reply.")
        for name in self.model_fields_set:
            if getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null.")
        return self


class MemoryExportItem(BaseModel):
    """One memory in the export file, with its source. Vectors are never included."""

    id: uuid.UUID
    type: MemoryTypeName
    content: str
    confidence: float
    status: MemoryStatusName
    edited: bool
    applies_to_every_reply: bool
    created_at: datetime
    updated_at: datetime
    source_message_id: uuid.UUID
    source_message_text: str
    conversation_id: uuid.UUID
    conversation_title: str | None


class MemoryExport(BaseModel):
    """Every memory of the user, active and archived, newest first."""

    memories: list[MemoryExportItem]


MAX_DISPLAY_NAME_LENGTH = 60

# Cleaned first, then measured: 1 to 60 characters once line breaks, control
# characters and repeated spaces are gone.
DisplayName = Annotated[
    Annotated[str, StringConstraints(strict=True)],
    AfterValidator(clean_display_name),
    StringConstraints(min_length=1, max_length=MAX_DISPLAY_NAME_LENGTH),
]


class ProfileRead(BaseModel):
    """The current user's profile. The name and initials are null while no name is set."""

    display_name: str | None
    initials: str | None
    # The account's email. Null for guests.
    email: str | None
    is_guest: bool


class ProfileUpdate(BaseModel):
    """Body for changing the display name."""

    model_config = ConfigDict(extra="forbid")

    display_name: DisplayName


class GuestSession(BaseModel):
    """A new guest's token, shown once, and its limits."""

    token: str
    expires_at: datetime
    daily_messages: int
