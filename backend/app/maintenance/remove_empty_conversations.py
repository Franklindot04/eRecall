"""Delete the local user's conversations that have no messages.

Run from backend/:

    uv run python -m app.maintenance.remove_empty_conversations            # delete them
    uv run python -m app.maintenance.remove_empty_conversations --dry-run  # only count them

It is meant for local use. It prints the count only.
"""

import argparse
import asyncio
import logging

from sqlalchemy import delete, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import get_settings
from app.db.local_user import find_local_user_id
from app.db.models import Conversation, Message
from app.db.session import create_engine, create_session_factory
from app.observability import setup_logging


async def remove_empty_conversations(
    session_factory: async_sessionmaker[AsyncSession],
    *,
    dry_run: bool = False,
) -> int:
    """Delete the local user's conversations without messages and return how many.

    With dry_run, nothing is deleted and the number that would be deleted is returned.
    """
    async with session_factory() as session:
        user_id = await find_local_user_id(session)
        if user_id is None:
            return 0
        empty = (
            Conversation.user_id == user_id,
            ~exists().where(Message.conversation_id == Conversation.id),
        )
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


async def _main(dry_run: bool) -> int:
    settings = get_settings()
    engine = create_engine(settings.require_database_url())
    try:
        session_factory = create_session_factory(engine)
        return await remove_empty_conversations(session_factory, dry_run=dry_run)
    finally:
        await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Delete the local user's conversations that have no messages."
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="print how many would be deleted without deleting them",
    )
    args = parser.parse_args()
    setup_logging(logging.WARNING)
    print(asyncio.run(_main(args.dry_run)))


if __name__ == "__main__":
    main()
