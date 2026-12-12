"""Delete conversations that have no messages, for every user or for one.

Run from backend/:

    uv run python -m app.maintenance.remove_empty_conversations            # delete them
    uv run python -m app.maintenance.remove_empty_conversations --dry-run  # only count them
    uv run python -m app.maintenance.remove_empty_conversations --user-id <uuid>

Without --user-id every user's empty conversations are deleted; with it, only
that user's. It prints the count only.
"""

import argparse
import asyncio
import logging
import uuid

from sqlalchemy import ColumnElement, delete, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import get_settings
from app.db.models import Conversation, Message
from app.db.session import create_engine, create_session_factory
from app.observability import setup_logging


async def remove_empty_conversations(
    session_factory: async_sessionmaker[AsyncSession],
    *,
    user_id: uuid.UUID | None = None,
    dry_run: bool = False,
) -> int:
    """Delete conversations without messages and return how many.

    With user_id, only that user's conversations are looked at. With dry_run,
    nothing is deleted and the number that would be deleted is returned.
    """
    empty: list[ColumnElement[bool]] = [~exists().where(Message.conversation_id == Conversation.id)]
    if user_id is not None:
        empty.append(Conversation.user_id == user_id)
    async with session_factory() as session:
        if dry_run:
            count = await session.scalar(
                select(func.count()).select_from(Conversation).where(*empty)
            )
            return count or 0
        result = await session.execute(
            delete(Conversation).where(*empty).returning(Conversation.id)
        )
        removed = len(result.all())
        await session.commit()
        return removed


async def _main(dry_run: bool, user_id: uuid.UUID | None) -> int:
    settings = get_settings()
    engine = create_engine(settings.require_database_url())
    try:
        session_factory = create_session_factory(engine)
        return await remove_empty_conversations(session_factory, user_id=user_id, dry_run=dry_run)
    finally:
        await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(description="Delete conversations that have no messages.")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="print how many would be deleted without deleting them",
    )
    parser.add_argument(
        "--user-id",
        type=uuid.UUID,
        default=None,
        help="only delete this user's empty conversations",
    )
    args = parser.parse_args()
    setup_logging(logging.WARNING)
    print(asyncio.run(_main(args.dry_run, args.user_id)))


if __name__ == "__main__":
    main()
