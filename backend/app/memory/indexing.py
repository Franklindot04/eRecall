"""Embed stored memories and put their vectors in the vector store."""

import logging
from collections.abc import Sequence

from app.db.models import Memory
from app.embeddings import EmbeddingProvider
from app.vectors import VectorStore

logger = logging.getLogger(__name__)


async def index_memories(
    memories: Sequence[Memory], embedder: EmbeddingProvider, store: VectorStore
) -> int:
    """Embed the memories in one call and upsert each vector. Returns how many were stored.

    Never raises. If embedding fails, the memories are kept without a vector, the
    failure is logged with each memory id and the error type only, and the
    reindex command can fill them in later.
    """
    if not memories:
        return 0
    try:
        vectors = await embedder.embed([memory.content for memory in memories])
    except Exception as error:
        for memory in memories:
            logger.warning("Embedding failed for memory %s (%s)", memory.id, type(error).__name__)
        return 0

    stored = 0
    for memory, vector in zip(memories, vectors, strict=False):
        try:
            await store.upsert(memory.id, memory.user_id, memory.status, embedder.model, vector)
        except Exception as error:
            logger.warning(
                "Storing the vector failed for memory %s (%s)", memory.id, type(error).__name__
            )
            continue
        stored += 1
    return stored
