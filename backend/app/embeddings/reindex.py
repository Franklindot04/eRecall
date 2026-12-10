"""Embed active memories and store their vectors in the selected vector store.

Run from backend/:

    uv run python -m app.embeddings.reindex                 # re-embed every active memory
    uv run python -m app.embeddings.reindex --missing-only  # only memories with no vector yet

It uses the embedding provider and vector store chosen by the settings, so it
is also how memories are copied into a new store. It prints counts only.
"""

import argparse
import asyncio
import logging
import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import get_settings
from app.db.models import Memory, MemoryStatus
from app.db.session import create_engine, create_session_factory
from app.embeddings import EmbeddingProvider, build_embedding_provider
from app.memory.indexing import index_memories
from app.vectors import VectorStore, build_vector_store

DEFAULT_BATCH_SIZE = 100


@dataclass(frozen=True, slots=True)
class ReindexResult:
    """Counts from one reindex run."""

    active: int
    embedded: int
    skipped: int
    failed: int


async def reindex(
    session_factory: async_sessionmaker[AsyncSession],
    embedder: EmbeddingProvider,
    store: VectorStore,
    *,
    missing_only: bool = False,
    batch_size: int = DEFAULT_BATCH_SIZE,
) -> ReindexResult:
    """Embed active memories in batches and upsert their vectors.

    With missing_only, memories that already have a vector in the store are
    skipped. A batch whose embedding fails is counted as failed and the run goes on.
    """
    if batch_size < 1:
        raise ValueError("batch_size must be at least 1.")

    active = embedded = skipped = 0
    last_id: uuid.UUID | None = None
    while True:
        query = (
            select(Memory)
            .where(Memory.status == MemoryStatus.ACTIVE.value)
            .order_by(Memory.id)
            .limit(batch_size)
        )
        if last_id is not None:
            query = query.where(Memory.id > last_id)
        async with session_factory() as session:
            batch = list(await session.scalars(query))
        if not batch:
            break
        last_id = batch[-1].id
        active += len(batch)

        if missing_only:
            have = await store.stored_ids([memory.id for memory in batch])
            todo = [memory for memory in batch if memory.id not in have]
            skipped += len(batch) - len(todo)
        else:
            todo = batch
        embedded += await index_memories(todo, embedder, store)

    return ReindexResult(
        active=active, embedded=embedded, skipped=skipped, failed=active - embedded - skipped
    )


async def _main(missing_only: bool, batch_size: int) -> ReindexResult:
    settings = get_settings()
    engine = create_engine(settings.require_database_url())
    try:
        session_factory = create_session_factory(engine)
        store = build_vector_store(settings, session_factory)
        embedder = build_embedding_provider(settings)
        return await reindex(
            session_factory, embedder, store, missing_only=missing_only, batch_size=batch_size
        )
    finally:
        await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Embed active memories and store their vectors in the selected vector store."
    )
    parser.add_argument(
        "--missing-only",
        action="store_true",
        help="only embed memories that have no vector yet",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=DEFAULT_BATCH_SIZE,
        help=f"memories per embedding request (default {DEFAULT_BATCH_SIZE})",
    )
    args = parser.parse_args()
    if args.batch_size < 1:
        parser.error("--batch-size must be at least 1")

    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(message)s")
    result = asyncio.run(_main(args.missing_only, args.batch_size))
    print(f"Active memories: {result.active}")
    print(f"Embedded: {result.embedded}")
    print(f"Skipped, already had a vector: {result.skipped}")
    print(f"Failed: {result.failed}")


if __name__ == "__main__":
    main()
