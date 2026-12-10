"""Archive event memories that have not changed for a while.

Run from backend/:

    uv run python -m app.maintenance.archive_stale_memories            # archive them
    uv run python -m app.maintenance.archive_stale_memories --dry-run  # only count them

An active event memory whose updated_at is older than ERECALL_EVENT_MEMORY_DAYS
(default 90) is archived, and its vector's status is changed to match. Facts,
preferences and goals never expire, and neither does a memory the user edited.
It prints the count only.
"""

import argparse
import asyncio
import logging
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import ColumnElement, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import get_settings
from app.db.models import Memory, MemoryStatus, MemoryType
from app.db.session import create_engine, create_session_factory
from app.vectors import VectorStore, build_vector_store

logger = logging.getLogger(__name__)


def _stale(cutoff: datetime) -> list[ColumnElement[bool]]:
    return [
        Memory.status == MemoryStatus.ACTIVE.value,
        Memory.type == MemoryType.EVENT.value,
        Memory.edited.is_(False),
        Memory.updated_at < cutoff,
    ]


async def archive_stale_memories(
    session_factory: async_sessionmaker[AsyncSession],
    store: VectorStore,
    days: int,
    *,
    dry_run: bool = False,
    now: datetime | None = None,
) -> int:
    """Archive active, unedited event memories older than `days` and return how many.

    With dry_run, nothing changes and the number that would be archived is returned.
    """
    cutoff = (now or datetime.now(UTC)) - timedelta(days=days)
    conditions = _stale(cutoff)
    async with session_factory() as session:
        if dry_run:
            count = await session.scalar(
                select(func.count()).select_from(Memory).where(*conditions)
            )
            return count or 0
        result = await session.execute(
            update(Memory)
            .where(*conditions)
            .values(status=MemoryStatus.ARCHIVED.value, updated_at=func.now())
            .returning(Memory.id)
        )
        archived: list[uuid.UUID] = list(result.scalars())
        await session.commit()

    for memory_id in archived:
        try:
            await store.set_status(memory_id, MemoryStatus.ARCHIVED.value)
        except Exception as error:
            logger.warning(
                "Archiving the vector failed for memory %s (%s)", memory_id, type(error).__name__
            )
    return len(archived)


async def _main(dry_run: bool) -> int:
    settings = get_settings()
    engine = create_engine(settings.require_database_url())
    try:
        session_factory = create_session_factory(engine)
        store = build_vector_store(settings, session_factory)
        return await archive_stale_memories(
            session_factory, store, settings.event_memory_days, dry_run=dry_run
        )
    finally:
        await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Archive event memories that have not changed for ERECALL_EVENT_MEMORY_DAYS."
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="print how many would be archived without archiving them",
    )
    args = parser.parse_args()
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(message)s")
    print(asyncio.run(_main(args.dry_run)))


if __name__ == "__main__":
    main()
