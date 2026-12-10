"""The interface every vector store implements."""

import uuid
from collections.abc import Sequence
from typing import Protocol

EMBEDDING_DIMENSIONS = 1536


class VectorStore(Protocol):
    """Keeps one vector per memory and finds the memories closest to a query vector.

    Every implementation stores the user and the status next to each vector, so
    it can filter a search without reading the memories table.
    """

    async def upsert(
        self,
        memory_id: uuid.UUID,
        user_id: uuid.UUID,
        status: str,
        model: str,
        vector: Sequence[float],
    ) -> None:
        """Store the vector for a memory, replacing any vector it already has."""
        ...

    async def delete(self, memory_id: uuid.UUID) -> None:
        """Remove the vector for a memory. Does nothing if there is none."""
        ...

    async def set_status(self, memory_id: uuid.UUID, status: str) -> None:
        """Record a memory's new status. Only active memories are searched."""
        ...

    async def search(
        self,
        user_id: uuid.UUID,
        vector: Sequence[float],
        limit: int,
        min_similarity: float,
    ) -> list[tuple[uuid.UUID, float]]:
        """Return (memory id, similarity) pairs for the user's active memories.

        Similarity is cosine similarity, from -1 to 1. Only pairs at or above
        min_similarity are returned, most similar first, at most `limit` of them.
        """
        ...

    async def stored_ids(self, memory_ids: Sequence[uuid.UUID]) -> set[uuid.UUID]:
        """Return the ids, out of those given, that already have a vector."""
        ...
