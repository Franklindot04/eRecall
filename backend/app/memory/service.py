"""Run an extractor for one user message and store what it finds."""

import logging
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload

from app.db.models import Memory, MemoryStatus, Message, MessageRole
from app.embeddings import EmbeddingProvider
from app.memory.base import MemoryExtractor
from app.memory.indexing import index_memories
from app.memory.language_model import RECENT_MESSAGE_LIMIT
from app.providers import ChatMessage
from app.vectors import VectorStore

logger = logging.getLogger(__name__)


def _normalise(content: str) -> str:
    return content.strip().lower()


async def extract_memories_for_message(
    session_factory: async_sessionmaker[AsyncSession],
    extractor: MemoryExtractor,
    message_id: uuid.UUID,
    embedder: EmbeddingProvider | None = None,
    vector_store: VectorStore | None = None,
) -> list[Memory]:
    """Find memories in one stored user message and save them, linked to it.

    A candidate whose content matches an active memory of the same user, ignoring
    case and surrounding spaces, is skipped. When an embedder and a vector store
    are given, each stored memory is then embedded and its vector stored; a
    memory whose embedding fails is kept without a vector. Errors are logged with
    the message id and the error type only, and never raised: the chat must not
    depend on this. Returns the memories that were stored.
    """
    try:
        async with session_factory() as session:
            message = await session.scalar(
                select(Message)
                .where(Message.id == message_id)
                .options(selectinload(Message.conversation))
            )
            if message is None or message.role != MessageRole.USER:
                return []

            earlier = await session.scalars(
                select(Message)
                .where(
                    Message.conversation_id == message.conversation_id,
                    Message.created_at < message.created_at,
                )
                .order_by(Message.created_at.desc())
                .limit(RECENT_MESSAGE_LIMIT)
            )
            recent = [
                ChatMessage(
                    role="user" if m.role == MessageRole.USER else "assistant", content=m.content
                )
                for m in reversed(list(earlier))
            ]

            candidates = await extractor.extract(message.content, recent)
            if not candidates:
                return []

            user_id = message.conversation.user_id
            keys = {_normalise(c.content) for c in candidates}
            existing = set(
                await session.scalars(
                    select(func.lower(func.trim(Memory.content))).where(
                        Memory.user_id == user_id,
                        Memory.status == MemoryStatus.ACTIVE.value,
                        func.lower(func.trim(Memory.content)).in_(keys),
                    )
                )
            )

            stored: list[Memory] = []
            for candidate in candidates:
                key = _normalise(candidate.content)
                if not key or key in existing:
                    continue
                existing.add(key)
                memory = Memory(
                    user_id=user_id,
                    source_message_id=message.id,
                    type=candidate.type,
                    content=candidate.content.strip(),
                    confidence=candidate.confidence,
                )
                session.add(memory)
                stored.append(memory)

            await session.commit()

        if embedder is not None and vector_store is not None:
            await index_memories(stored, embedder, vector_store)
        return stored
    except Exception as error:
        logger.warning(
            "Memory extraction failed for message %s (%s)", message_id, type(error).__name__
        )
        return []
