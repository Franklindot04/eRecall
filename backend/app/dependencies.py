"""Dependencies shared by the API routes."""

import uuid
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import Settings
from app.db.models import User
from app.memory import MemoryExtractor
from app.providers import ChatProvider


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """Open a database session for one request."""
    factory: async_sessionmaker[AsyncSession] = request.app.state.session_factory
    async with factory() as session:
        yield session


def get_provider(request: Request) -> ChatProvider:
    """Return the chat provider chosen at startup."""
    provider: ChatProvider = request.app.state.provider
    return provider


async def get_local_user_id(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> uuid.UUID:
    """Find the local user created by the first migration.

    The user is looked up by the display name in ERECALL_LOCAL_USER_NAME.
    """
    settings: Settings = request.app.state.settings
    user_id = await session.scalar(
        select(User.id)
        .where(User.display_name == settings.local_user_name)
        .order_by(User.created_at)
        .limit(1)
    )
    if user_id is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="The local user was not found. Run the database migrations.",
        )
    return user_id


SessionDep = Annotated[AsyncSession, Depends(get_session)]
ProviderDep = Annotated[ChatProvider, Depends(get_provider)]
LocalUserDep = Annotated[uuid.UUID, Depends(get_local_user_id)]


def get_memory_extractor(request: Request) -> MemoryExtractor | None:
    """Return the memory extractor chosen at startup, or None when extraction is off."""
    extractor: MemoryExtractor | None = request.app.state.memory_extractor
    return extractor


MemoryExtractorDep = Annotated[MemoryExtractor | None, Depends(get_memory_extractor)]
