"""Find the stored memories that are most related to a new user message."""

import logging
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Memory, MemoryStatus
from app.embeddings import EmbeddingProvider
from app.providers import ChatMessage
from app.vectors import VectorStore

logger = logging.getLogger(__name__)

MEMORY_INSTRUCTION = (
    "These are things the user shared in earlier conversations. Use them when they "
    "are relevant to your reply. Do not repeat them back unless the user asks."
)


async def retrieve_memories(
    session: AsyncSession,
    embedder: EmbeddingProvider,
    store: VectorStore,
    user_id: uuid.UUID,
    text: str,
    *,
    limit: int,
    min_similarity: float,
) -> list[Memory]:
    """Return the user's active memories closest in meaning to `text`, most similar first.

    The text is embedded and the vector store is searched for the user. The
    memories are then loaded in the order the store returned them. A memory
    that is archived, or that has no vector, is never returned. If embedding or
    search fails, the error type is logged and no memories are returned, so the
    chat can go on without them.
    """
    try:
        vectors = await embedder.embed([text])
        hits = await store.search(user_id, vectors[0], limit, min_similarity)
    except Exception as error:
        logger.warning("Memory retrieval failed (%s)", type(error).__name__)
        return []

    if not hits:
        return []
    ids = [memory_id for memory_id, _ in hits]
    found = await session.scalars(
        select(Memory).where(
            Memory.id.in_(ids),
            Memory.user_id == user_id,
            Memory.status == MemoryStatus.ACTIVE.value,
        )
    )
    by_id = {memory.id: memory for memory in found}
    return [by_id[memory_id] for memory_id in ids if memory_id in by_id]


def memory_system_message(memories: list[Memory]) -> ChatMessage:
    """Build the system message that hands retrieved memories to the chat provider."""
    lines = [f"{number}. {memory.content}" for number, memory in enumerate(memories, start=1)]
    return ChatMessage(role="system", content=MEMORY_INSTRUCTION + "\n\n" + "\n".join(lines))
