"""Vector stores and the factory that picks one from the settings."""

from collections.abc import Callable

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import ConfigurationError, Settings
from app.vectors.base import EMBEDDING_DIMENSIONS, VectorStore
from app.vectors.pgvector import PgVectorStore

StoreFactory = Callable[[Settings, async_sessionmaker[AsyncSession]], VectorStore]

# Every supported value of ERECALL_VECTOR_STORE. A new store is added here.
_STORES: dict[str, StoreFactory] = {
    "pgvector": lambda settings, session_factory: PgVectorStore(session_factory),
}


def build_vector_store(
    settings: Settings, session_factory: async_sessionmaker[AsyncSession]
) -> VectorStore:
    """Return the store named by ERECALL_VECTOR_STORE, or stop with a clear message."""
    factory = _STORES.get(settings.vector_store)
    if factory is None:
        supported = ", ".join(f'"{name}"' for name in _STORES)
        raise ConfigurationError(
            f'ERECALL_VECTOR_STORE is "{settings.vector_store}", which is not a supported '
            f"vector store. Supported values: {supported}."
        )
    return factory(settings, session_factory)


__all__ = ["EMBEDDING_DIMENSIONS", "PgVectorStore", "VectorStore", "build_vector_store"]
