"""Find the local user, the one person eRecall serves until there are accounts."""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import User


async def find_local_user(session: AsyncSession) -> User | None:
    """Return the local user: the first user, created by the first migration.

    The user is found by age rather than by name, so changing the display name
    in Settings never loses it.
    """
    user: User | None = await session.scalar(
        select(User).order_by(User.created_at, User.id).limit(1)
    )
    return user


async def find_local_user_id(session: AsyncSession) -> uuid.UUID | None:
    """Return the local user's id, or None when the migrations have not run."""
    user = await find_local_user(session)
    return user.id if user else None
