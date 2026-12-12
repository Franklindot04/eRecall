"""Remove guests whose time is up, with their conversations.

Run from backend/:

    uv run python -m app.maintenance.remove_expired_guests            # remove them
    uv run python -m app.maintenance.remove_expired_guests --dry-run  # only count them

A guest started more than ERECALL_GUEST_RETENTION_HOURS ago (default 24) is
removed. Its conversations and messages go with it through the database
cascades. Signed-in users are never touched. It prints the count only.
"""

import argparse
import asyncio
import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import ColumnElement, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import get_settings
from app.db.models import User
from app.db.session import create_engine, create_session_factory
from app.observability import setup_logging


def _expired(cutoff: datetime) -> list[ColumnElement[bool]]:
    return [User.is_guest.is_(True), User.created_at <= cutoff]


async def remove_expired_guests(
    session_factory: async_sessionmaker[AsyncSession],
    hours: int,
    *,
    dry_run: bool = False,
    now: datetime | None = None,
) -> int:
    """Delete guests started more than `hours` ago and return how many.

    With dry_run, nothing is deleted and the number that would be deleted is returned.
    """
    cutoff = (now or datetime.now(UTC)) - timedelta(hours=hours)
    conditions = _expired(cutoff)
    async with session_factory() as session:
        if dry_run:
            count = await session.scalar(select(func.count()).select_from(User).where(*conditions))
            return count or 0
        result = await session.execute(delete(User).where(*conditions).returning(User.id))
        removed = len(result.all())
        await session.commit()
        return removed


async def _main(dry_run: bool) -> int:
    settings = get_settings()
    engine = create_engine(settings.require_database_url())
    try:
        session_factory = create_session_factory(engine)
        return await remove_expired_guests(
            session_factory, settings.guest_retention_hours, dry_run=dry_run
        )
    finally:
        await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Remove guests older than ERECALL_GUEST_RETENTION_HOURS, with their data."
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="print how many would be removed without removing them",
    )
    args = parser.parse_args()
    setup_logging(logging.WARNING)
    print(asyncio.run(_main(args.dry_run)))


if __name__ == "__main__":
    main()
