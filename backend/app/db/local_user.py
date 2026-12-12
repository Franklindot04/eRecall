"""Find the local user: the first user, which an account can take over once."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import User


async def find_local_user(session: AsyncSession) -> User | None:
    """Return the local user: the first user, created by the first migration.

    The user is found by age rather than by name, so changing the display name
    in Settings never loses it. With ERECALL_CLAIM_LOCAL_DATA, the first
    signed-in account takes it over.
    """
    user: User | None = await session.scalar(
        select(User).order_by(User.created_at, User.id).limit(1)
    )
    return user
