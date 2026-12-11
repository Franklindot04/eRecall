"""Dependencies shared by the API routes."""

import uuid
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import Settings
from app.db.local_user import find_local_user_id
from app.embeddings import EmbeddingProvider
from app.memory import MemoryExtractor, MemoryReconciler
from app.providers import ChatProvider
from app.vectors import VectorStore


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """Open a database session for one request."""
    factory: async_sessionmaker[AsyncSession] = request.app.state.session_factory
    async with factory() as session:
        yield session


def get_provider(request: Request) -> ChatProvider:
    """Return the chat provider chosen at startup."""
    provider: ChatProvider = request.app.state.provider
    return provider


async def get_local_user_id(session: Annotated[AsyncSession, Depends(get_session)]) -> uuid.UUID:
    """Find the local user created by the first migration."""
    user_id = await find_local_user_id(session)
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


def get_embedder(request: Request) -> EmbeddingProvider:
    """Return the embedding provider chosen at startup."""
    embedder: EmbeddingProvider = request.app.state.embedder
    return embedder


def get_vector_store(request: Request) -> VectorStore:
    """Return the vector store chosen at startup."""
    store: VectorStore = request.app.state.vector_store
    return store


def get_settings_from_app(request: Request) -> Settings:
    """Return the settings the app was built with."""
    settings: Settings = request.app.state.settings
    return settings


EmbedderDep = Annotated[EmbeddingProvider, Depends(get_embedder)]
VectorStoreDep = Annotated[VectorStore, Depends(get_vector_store)]
SettingsDep = Annotated[Settings, Depends(get_settings_from_app)]


def get_memory_reconciler(request: Request) -> MemoryReconciler:
    """Return the memory reconciler chosen at startup."""
    reconciler: MemoryReconciler = request.app.state.memory_reconciler
    return reconciler


MemoryReconcilerDep = Annotated[MemoryReconciler, Depends(get_memory_reconciler)]
