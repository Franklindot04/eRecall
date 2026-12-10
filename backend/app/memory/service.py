"""Run an extractor for one user message and store what it finds."""

import logging
import uuid
from typing import cast

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload

from app.db.models import Memory, MemoryStatus, Message, MessageRole
from app.embeddings import EmbeddingProvider
from app.memory.base import MemoryCandidate, MemoryExtractor, MemoryKind
from app.memory.indexing import index_memories
from app.memory.language_model import RECENT_MESSAGE_LIMIT
from app.memory.reconcile import (
    KEEP,
    MAX_SIMILAR_MEMORIES,
    MemoryReconciler,
    Reconciliation,
    SimilarMemory,
)
from app.providers import ChatMessage
from app.vectors import VectorStore

logger = logging.getLogger(__name__)

DEFAULT_RECONCILE_MIN_SIMILARITY = 0.6


def _normalise(content: str) -> str:
    return content.strip().lower()


async def _similar_memories(
    session: AsyncSession,
    store: VectorStore,
    user_id: uuid.UUID,
    vector: list[float],
    min_similarity: float,
) -> list[SimilarMemory]:
    """The user's active memories closest to the vector, most similar first, at most three."""
    hits = await store.search(user_id, vector, MAX_SIMILAR_MEMORIES, min_similarity)
    if not hits:
        return []
    found = await session.scalars(
        select(Memory).where(
            Memory.id.in_([memory_id for memory_id, _ in hits]),
            Memory.user_id == user_id,
            Memory.status == MemoryStatus.ACTIVE.value,
        )
    )
    by_id = {memory.id: memory for memory in found}
    return [
        SimilarMemory(
            id=memory_id,
            type=cast(MemoryKind, by_id[memory_id].type),
            content=by_id[memory_id].content,
            similarity=similarity,
        )
        for memory_id, similarity in hits
        if memory_id in by_id
    ]


async def _reconcile(
    session: AsyncSession,
    message_id: uuid.UUID,
    user_id: uuid.UUID,
    candidate: MemoryCandidate,
    source_text: str,
    embedder: EmbeddingProvider,
    store: VectorStore,
    reconciler: MemoryReconciler,
    min_similarity: float,
) -> tuple[Reconciliation, list[float] | None]:
    """Embed the candidate, find similar memories and ask the reconciler.

    Any error keeps the candidate. Only the message id and the error type are logged.
    """
    vector: list[float] | None = None
    try:
        [vector] = await embedder.embed([candidate.content])
        similar = await _similar_memories(session, store, user_id, vector, min_similarity)
        if not similar:
            return KEEP, vector
        return await reconciler.reconcile(candidate, similar, source_text), vector
    except Exception as error:
        logger.warning(
            "Memory reconciliation failed for message %s (%s)", message_id, type(error).__name__
        )
        return KEEP, vector


async def _store_vector(
    store: VectorStore, embedder: EmbeddingProvider, memory: Memory, vector: list[float] | None
) -> None:
    """Upsert the vector made while reconciling, or embed the memory when there is none."""
    if vector is None:
        await index_memories([memory], embedder, store)
        return
    try:
        await store.upsert(memory.id, memory.user_id, memory.status, embedder.model, vector)
    except Exception as error:
        logger.warning(
            "Storing the vector failed for memory %s (%s)", memory.id, type(error).__name__
        )


async def _archive_in_store(store: VectorStore, memory_ids: list[uuid.UUID]) -> None:
    for memory_id in memory_ids:
        try:
            await store.set_status(memory_id, MemoryStatus.ARCHIVED.value)
        except Exception as error:
            logger.warning(
                "Archiving the vector failed for memory %s (%s)", memory_id, type(error).__name__
            )


async def extract_memories_for_message(
    session_factory: async_sessionmaker[AsyncSession],
    extractor: MemoryExtractor,
    message_id: uuid.UUID,
    embedder: EmbeddingProvider | None = None,
    vector_store: VectorStore | None = None,
    reconciler: MemoryReconciler | None = None,
    reconcile_min_similarity: float = DEFAULT_RECONCILE_MIN_SIMILARITY,
) -> list[Memory]:
    """Find memories in one stored user message and save them, linked to it.

    Each candidate goes through these steps, in order:

    1. A candidate whose content matches an active memory of the same user,
       ignoring case and surrounding spaces, is skipped.
    2. With an embedder, a vector store and a reconciler, the candidate is
       embedded, the user's three most similar active memories at or above
       reconcile_min_similarity are found, and the reconciler, which also gets
       the message text, decides: keep it, skip it, or keep it and archive the
       memories it replaces. Archived
       memories are archived in the database and in the vector store.
    3. A kept memory is stored and its vector upserted. A memory whose
       embedding fails is kept without a vector.

    Candidates are handled one at a time, so a later one is compared with an
    earlier one from the same message. Errors are logged with ids and the error
    type only, and never raised: the chat must not depend on this. A failure
    while reconciling keeps the candidate. Returns the memories that were stored.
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

                result, vector = KEEP, None
                if embedder is not None and vector_store is not None and reconciler is not None:
                    result, vector = await _reconcile(
                        session,
                        message.id,
                        user_id,
                        candidate,
                        message.content,
                        embedder,
                        vector_store,
                        reconciler,
                        reconcile_min_similarity,
                    )
                if result.decision == "skip":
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
                archived: list[uuid.UUID] = []
                if result.decision == "replace" and result.replace:
                    replaced = await session.scalars(
                        select(Memory).where(
                            Memory.id.in_(result.replace),
                            Memory.user_id == user_id,
                            Memory.status == MemoryStatus.ACTIVE.value,
                        )
                    )
                    for old in replaced:
                        old.status = MemoryStatus.ARCHIVED.value
                        archived.append(old.id)
                await session.commit()
                stored.append(memory)

                if embedder is not None and vector_store is not None:
                    await _archive_in_store(vector_store, archived)
                    await _store_vector(vector_store, embedder, memory, vector)
        return stored
    except Exception as error:
        logger.warning(
            "Memory extraction failed for message %s (%s)", message_id, type(error).__name__
        )
        return []
