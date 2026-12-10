"""A vector store kept in PostgreSQL with the pgvector extension."""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

from pgvector.sqlalchemy import VECTOR
from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    delete,
    func,
    select,
    update,
)
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import Mapped, mapped_column

from app.db.models import Base, MemoryStatus
from app.vectors.base import EMBEDDING_DIMENSIONS


def _now() -> datetime:
    return datetime.now(UTC)


class MemoryEmbedding(Base):
    """The vector for one memory, with the owner and status copied next to it."""

    __tablename__ = "memory_embeddings"
    __table_args__ = (
        CheckConstraint("status IN ('active', 'archived')", name="memory_embeddings_status_check"),
        Index("ix_memory_embeddings_user_id_status", "user_id", "status"),
        Index(
            "ix_memory_embeddings_embedding_hnsw",
            "embedding",
            postgresql_using="hnsw",
            postgresql_ops={"embedding": "vector_cosine_ops"},
        ),
    )

    memory_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("memories.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID]
    status: Mapped[str] = mapped_column(String(16))
    model: Mapped[str] = mapped_column(String(200))
    embedding: Mapped[list[float]] = mapped_column(VECTOR(EMBEDDING_DIMENSIONS))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now(), onupdate=_now
    )


def _check_dimensions(vector: Sequence[float]) -> list[float]:
    if len(vector) != EMBEDDING_DIMENSIONS:
        raise ValueError(
            f"Expected a vector with {EMBEDDING_DIMENSIONS} dimensions, got {len(vector)}."
        )
    return [float(value) for value in vector]


class PgVectorStore:
    """Stores vectors in the memory_embeddings table and searches them by cosine distance.

    Each call opens its own session and commits before it returns. The table's
    foreign key to memories cascades, so deleting a memory, or the message,
    conversation or user it came from, removes its vector in the same transaction.
    """

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def upsert(
        self,
        memory_id: uuid.UUID,
        user_id: uuid.UUID,
        status: str,
        model: str,
        vector: Sequence[float],
    ) -> None:
        values = {
            "memory_id": memory_id,
            "user_id": user_id,
            "status": status,
            "model": model,
            "embedding": _check_dimensions(vector),
        }
        statement = insert(MemoryEmbedding).values(**values)
        statement = statement.on_conflict_do_update(
            index_elements=[MemoryEmbedding.memory_id],
            set_={
                "user_id": statement.excluded.user_id,
                "status": statement.excluded.status,
                "model": statement.excluded.model,
                "embedding": statement.excluded.embedding,
                "updated_at": func.now(),
            },
        )
        async with self._session_factory() as session:
            await session.execute(statement)
            await session.commit()

    async def delete(self, memory_id: uuid.UUID) -> None:
        async with self._session_factory() as session:
            await session.execute(
                delete(MemoryEmbedding).where(MemoryEmbedding.memory_id == memory_id)
            )
            await session.commit()

    async def set_status(self, memory_id: uuid.UUID, status: str) -> None:
        async with self._session_factory() as session:
            await session.execute(
                update(MemoryEmbedding)
                .where(MemoryEmbedding.memory_id == memory_id)
                .values(status=status, updated_at=func.now())
            )
            await session.commit()

    async def search(
        self,
        user_id: uuid.UUID,
        vector: Sequence[float],
        limit: int,
        min_similarity: float,
    ) -> list[tuple[uuid.UUID, float]]:
        distance = MemoryEmbedding.embedding.cosine_distance(_check_dimensions(vector))
        query = (
            select(MemoryEmbedding.memory_id, (1 - distance).label("similarity"))
            .where(
                MemoryEmbedding.user_id == user_id,
                MemoryEmbedding.status == MemoryStatus.ACTIVE.value,
                1 - distance >= min_similarity,
            )
            .order_by(distance, MemoryEmbedding.memory_id)
            .limit(limit)
        )
        async with self._session_factory() as session:
            rows = await session.execute(query)
            return [(memory_id, float(similarity)) for memory_id, similarity in rows]

    async def stored_ids(self, memory_ids: Sequence[uuid.UUID]) -> set[uuid.UUID]:
        if not memory_ids:
            return set()
        async with self._session_factory() as session:
            found = await session.scalars(
                select(MemoryEmbedding.memory_id).where(
                    MemoryEmbedding.memory_id.in_(list(memory_ids))
                )
            )
            return set(found)
