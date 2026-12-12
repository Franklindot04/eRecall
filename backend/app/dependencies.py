"""Dependencies shared by the API routes."""

import uuid
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.accounts import guest_for_token, user_for_identity
from app.auth import AuthError, AuthProvider
from app.config import Settings
from app.db.models import User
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


SessionDep = Annotated[AsyncSession, Depends(get_session)]
ProviderDep = Annotated[ChatProvider, Depends(get_provider)]

SIGN_IN = "Sign in to continue."
GUESTS_HAVE_NO_MEMORIES = "Memories are off for guests. Sign in to keep memories."


def _unauthorized(detail: str = SIGN_IN) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


async def get_current_user(request: Request, session: SessionDep) -> User:
    """Return the user who sent the request, or answer 401.

    "Authorization: Bearer <token>" is checked by the auth provider; the account
    is created on its first request. "Authorization: Guest <token>" names a
    guest that has not expired.
    """
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    token = token.strip()
    if not token:
        raise _unauthorized()
    settings: Settings = request.app.state.settings
    match scheme.lower():
        case "bearer":
            auth_provider: AuthProvider = request.app.state.auth_provider
            try:
                identity = await auth_provider.verify(token)
            except AuthError as error:
                raise _unauthorized(str(error)) from None
            return await user_for_identity(session, identity, settings)
        case "guest":
            guest = await guest_for_token(session, token, settings)
            if guest is None:
                raise _unauthorized("The guest session has ended. Sign in or start a new one.")
            return guest
        case _:
            raise _unauthorized()


CurrentUserDep = Annotated[User, Depends(get_current_user)]


async def get_current_user_id(user: CurrentUserDep) -> uuid.UUID:
    """The id of the user who sent the request."""
    return user.id


CurrentUserIdDep = Annotated[uuid.UUID, Depends(get_current_user_id)]


async def require_account(user: CurrentUserDep) -> User:
    """Answer 403 for a guest: some features need a signed-in account."""
    if user.is_guest:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=GUESTS_HAVE_NO_MEMORIES)
    return user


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
