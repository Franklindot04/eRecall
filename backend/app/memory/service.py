"""Run an extractor for one user message and store what it finds."""

import logging
import uuid
from typing import cast

from opentelemetry.trace import Span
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
    SKIP,
    MemoryReconciler,
    Reconciliation,
    SimilarMemory,
)
from app.observability.metrics import extraction_failures, memory_decisions, tracer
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


async def reconcile_candidate(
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

    Returns the decision and the candidate's vector, or None when embedding
    failed. Any error keeps the candidate. Only the message id and the error
    type are logged. A "memory.reconcile" span records how many similar
    memories were found, the decision and how many memories it replaces.
    """
    with tracer.start_as_current_span(
        "memory.reconcile", record_exception=False, set_status_on_exception=False
    ) as span:
        vector: list[float] | None = None
        result = KEEP
        try:
            [vector] = await embedder.embed([candidate.content])
            similar = await _similar_memories(session, store, user_id, vector, min_similarity)
            span.set_attribute("erecall.reconcile.similar", len(similar))
            if similar:
                result = await reconciler.reconcile(candidate, similar, source_text)
        except Exception as error:
            span.set_attribute("error.type", type(error).__name__)
            logger.warning(
                "Memory reconciliation failed for message %s (%s)",
                message_id,
                type(error).__name__,
            )
        span.set_attribute("erecall.reconcile.decision", result.decision)
        span.set_attribute("erecall.reconcile.replaced", len(result.replace))
        return result, vector


def is_exact_duplicate(content: str, existing: set[str]) -> bool:
    """True when the content, ignoring case and surrounding spaces, is empty or already kept."""
    key = _normalise(content)
    return not key or key in existing


def _count(decision: Reconciliation) -> None:
    outcome = {"keep": "stored", "skip": "skipped", "replace": "replaced"}[decision.decision]
    memory_decisions.add(1, {"outcome": outcome})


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
    3. A kept memory is stored, with the extractor's every_reply flag, and its
       vector upserted. A memory that replaces one sent with every reply is
       sent with every reply too. A memory whose embedding fails is kept
       without a vector.

    Candidates are handled one at a time, so a later one is compared with an
    earlier one from the same message. Errors are logged with ids and the error
    type only, and never raised: the chat must not depend on this. A failure
    while reconciling keeps the candidate. Returns the memories that were stored.

    A "memory.extract" span records how many candidates were found and stored.
    Each candidate is counted as stored, skipped or replaced, and a failure is
    counted as an extraction failure.
    """
    with tracer.start_as_current_span(
        "memory.extract", record_exception=False, set_status_on_exception=False
    ) as span:
        try:
            return await _extract_and_store(
                span,
                session_factory,
                extractor,
                message_id,
                embedder,
                vector_store,
                reconciler,
                reconcile_min_similarity,
            )
        except Exception as error:
            span.set_attribute("error.type", type(error).__name__)
            extraction_failures.add(1, {"reason": "error"})
            logger.warning(
                "Memory extraction failed for message %s (%s)", message_id, type(error).__name__
            )
            return []


async def _extract_and_store(
    span: Span,
    session_factory: async_sessionmaker[AsyncSession],
    extractor: MemoryExtractor,
    message_id: uuid.UUID,
    embedder: EmbeddingProvider | None,
    vector_store: VectorStore | None,
    reconciler: MemoryReconciler | None,
    reconcile_min_similarity: float,
) -> list[Memory]:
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
        span.set_attribute("erecall.recent_messages", len(recent))

        candidates = await extractor.extract(message.content, recent)
        span.set_attribute("erecall.extraction.candidates", len(candidates))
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
            if is_exact_duplicate(candidate.content, existing):
                _count(SKIP)
                continue

            result, vector = KEEP, None
            if embedder is not None and vector_store is not None and reconciler is not None:
                result, vector = await reconcile_candidate(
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
            _count(result)
            if result.decision == "skip":
                continue

            existing.add(_normalise(candidate.content))
            memory = Memory(
                user_id=user_id,
                source_message_id=message.id,
                type=candidate.type,
                content=candidate.content.strip(),
                confidence=candidate.confidence,
                applies_to_every_reply=candidate.every_reply,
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
                    # The new memory updates the same reply preference, so it
                    # keeps being sent with every reply.
                    if old.applies_to_every_reply:
                        memory.applies_to_every_reply = True
            await session.commit()
            stored.append(memory)

            if embedder is not None and vector_store is not None:
                await _archive_in_store(vector_store, archived)
                await _store_vector(vector_store, embedder, memory, vector)
        span.set_attribute("erecall.extraction.stored", len(stored))
    return stored
