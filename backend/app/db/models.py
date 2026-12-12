"""SQLAlchemy models for users, conversations, messages and memories."""

import uuid
from datetime import UTC, datetime
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def _now() -> datetime:
    return datetime.now(UTC)


class MessageRole(StrEnum):
    """Who wrote a message."""

    USER = "user"
    ASSISTANT = "assistant"


class MemoryType(StrEnum):
    """What kind of thing a memory records."""

    FACT = "fact"
    PREFERENCE = "preference"
    EVENT = "event"
    GOAL = "goal"


class MemoryStatus(StrEnum):
    """Whether a memory is in use."""

    ACTIVE = "active"
    ARCHIVED = "archived"


MAX_MEMORY_LENGTH = 500


class Base(DeclarativeBase):
    """Base class for all models."""


class User(Base):
    """A person who owns conversations."""

    __tablename__ = "users"
    __table_args__ = (
        Index("ix_users_guest_created_at", "created_at", postgresql_where=text("is_guest")),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    display_name: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now()
    )
    # The auth provider's id for the account. Null for guests and for the local
    # user until an account takes it over.
    auth_subject: Mapped[str | None] = mapped_column(String(255), unique=True)
    email: Mapped[str | None] = mapped_column(String(320))
    is_guest: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    # SHA-256 of a guest's token, in hex. The token itself is never stored.
    guest_token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    conversations: Mapped[list[Conversation]] = relationship(
        back_populates="user", cascade="all, delete-orphan", passive_deletes=True
    )


class Conversation(Base):
    """A conversation between a user and the assistant."""

    __tablename__ = "conversations"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now(), onupdate=_now
    )

    user: Mapped[User] = relationship(back_populates="conversations")
    messages: Mapped[list[Message]] = relationship(
        back_populates="conversation",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="Message.created_at",
    )


class Message(Base):
    """One message in a conversation."""

    __tablename__ = "messages"
    __table_args__ = (
        CheckConstraint("role IN ('user', 'assistant')", name="messages_role_check"),
        Index("ix_messages_conversation_id_created_at", "conversation_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("conversations.id", ondelete="CASCADE")
    )
    role: Mapped[str] = mapped_column(String(16))
    content: Mapped[str] = mapped_column(Text)
    model_name: Mapped[str | None] = mapped_column(String(200))
    # True for a streamed reply the user stopped: the content is what was
    # written up to then.
    stopped: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now()
    )

    conversation: Mapped[Conversation] = relationship(back_populates="messages")
    memories: Mapped[list[Memory]] = relationship(
        back_populates="source_message", cascade="all, delete-orphan", passive_deletes=True
    )


class Memory(Base):
    """Something about the user worth keeping, linked to the message it came from."""

    __tablename__ = "memories"
    __table_args__ = (
        CheckConstraint(
            "type IN ('fact', 'preference', 'event', 'goal')", name="memories_type_check"
        ),
        CheckConstraint("status IN ('active', 'archived')", name="memories_status_check"),
        CheckConstraint("confidence >= 0 AND confidence <= 1", name="memories_confidence_check"),
        CheckConstraint(
            f"char_length(content) BETWEEN 1 AND {MAX_MEMORY_LENGTH}",
            name="memories_content_length_check",
        ),
        Index("ix_memories_user_id_status", "user_id", "status"),
        Index("ix_memories_source_message_id", "source_message_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    source_message_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("messages.id", ondelete="CASCADE")
    )
    type: Mapped[str] = mapped_column(String(16))
    content: Mapped[str] = mapped_column(Text)
    confidence: Mapped[float] = mapped_column(Float)
    status: Mapped[str] = mapped_column(
        String(16), default=MemoryStatus.ACTIVE.value, server_default=MemoryStatus.ACTIVE.value
    )
    edited: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    # A preference about how the user wants replies, sent with every reply
    # whether or not it is similar to the new message.
    applies_to_every_reply: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now(), onupdate=_now
    )

    source_message: Mapped[Message] = relationship(back_populates="memories")
