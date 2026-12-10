"""Find the stored memories to send with a reply: the ones that apply to every
reply, then the ones most related to the new user message."""

import logging
import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Memory, MemoryStatus
from app.embeddings import EmbeddingProvider
from app.observability.metrics import tracer
from app.providers import ChatMessage
from app.vectors import VectorStore

logger = logging.getLogger(__name__)

DEFAULT_EVERY_REPLY_LIMIT = 5

MEMORY_INSTRUCTION = (
    "These are things the user shared in earlier conversations. Use them when they "
    "are relevant to your reply. Do not repeat them back unless the user asks."
)


@dataclass(frozen=True, slots=True)
class RetrievedMemory:
    """A memory chosen for a reply.

    `similarity` is the cosine similarity to the message, or None for a memory
    sent because it applies to every reply.
    """

    memory: Memory
    similarity: float | None

    @property
    def every_reply(self) -> bool:
        return self.similarity is None


async def _every_reply_memories(
    session: AsyncSession, user_id: uuid.UUID, limit: int
) -> list[Memory]:
    """The user's active memories that apply to every reply, newest first."""
    if limit < 1:
        return []
    found = await session.scalars(
        select(Memory)
        .where(
            Memory.user_id == user_id,
            Memory.status == MemoryStatus.ACTIVE.value,
            Memory.applies_to_every_reply.is_(True),
        )
        .order_by(Memory.created_at.desc(), Memory.id)
        .limit(limit)
    )
    return list(found)


async def retrieve_scored_memories(
    session: AsyncSession,
    embedder: EmbeddingProvider,
    store: VectorStore,
    user_id: uuid.UUID,
    text: str,
    *,
    limit: int,
    min_similarity: float,
    every_reply_limit: int = DEFAULT_EVERY_REPLY_LIMIT,
) -> list[RetrievedMemory]:
    """Return the memories to send with a reply to `text`.

    1. First, the user's active memories that apply to every reply, newest
       first, at most every_reply_limit, whatever the message says.
    2. Then the active memories closest in meaning to `text`, most similar
       first, at most `limit`, each with a cosine similarity of at least
       min_similarity. A memory already added in step 1 is not repeated.

    Archived memories are never returned, and memories without a vector are
    only returned by step 1. If embedding or search fails, the error type is
    logged and only the step 1 memories are returned, so the chat can go on.
    A "memory.retrieve" span records the limit and how many memories of each
    kind were found.
    """
    with tracer.start_as_current_span(
        "memory.retrieve", record_exception=False, set_status_on_exception=False
    ) as span:
        span.set_attribute("erecall.retrieval.limit", limit)
        every_reply = await _every_reply_memories(session, user_id, every_reply_limit)
        chosen = [RetrievedMemory(memory, None) for memory in every_reply]
        span.set_attribute("erecall.retrieval.every_reply", len(chosen))
        taken = {memory.id for memory in every_reply}
        try:
            vectors = await embedder.embed([text])
            # Search a little further, so memories already taken do not use up the limit.
            hits = await store.search(user_id, vectors[0], limit + len(taken), min_similarity)
        except Exception as error:
            span.set_attribute("error.type", type(error).__name__)
            logger.warning("Memory retrieval failed (%s)", type(error).__name__)
            span.set_attribute("erecall.retrieval.memories", len(chosen))
            return chosen
        hits = [(memory_id, similarity) for memory_id, similarity in hits if memory_id not in taken]
        hits = hits[:limit]
        span.set_attribute("erecall.retrieval.hits", len(hits))

        if hits:
            found = await session.scalars(
                select(Memory).where(
                    Memory.id.in_([memory_id for memory_id, _ in hits]),
                    Memory.user_id == user_id,
                    Memory.status == MemoryStatus.ACTIVE.value,
                )
            )
            by_id = {memory.id: memory for memory in found}
            chosen += [
                RetrievedMemory(by_id[memory_id], similarity)
                for memory_id, similarity in hits
                if memory_id in by_id
            ]
        span.set_attribute("erecall.retrieval.memories", len(chosen))
        return chosen


async def retrieve_memories(
    session: AsyncSession,
    embedder: EmbeddingProvider,
    store: VectorStore,
    user_id: uuid.UUID,
    text: str,
    *,
    limit: int,
    min_similarity: float,
    every_reply_limit: int = DEFAULT_EVERY_REPLY_LIMIT,
) -> list[Memory]:
    """Return the memories from retrieve_scored_memories, every-reply memories first."""
    chosen = await retrieve_scored_memories(
        session,
        embedder,
        store,
        user_id,
        text,
        limit=limit,
        min_similarity=min_similarity,
        every_reply_limit=every_reply_limit,
    )
    return [item.memory for item in chosen]


def memory_system_message(memories: list[Memory]) -> ChatMessage:
    """Build the system message that hands retrieved memories to the chat provider."""
    lines = [f"{number}. {memory.content}" for number, memory in enumerate(memories, start=1)]
    return ChatMessage(role="system", content=MEMORY_INSTRUCTION + "\n\n" + "\n".join(lines))
