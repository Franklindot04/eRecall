"""FastAPI application for eRecall."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import Settings, get_settings
from app.conversations import router as conversations_router
from app.db.session import create_engine, create_session_factory
from app.embeddings import EmbeddingProvider, build_embedding_provider
from app.memories import router as memories_router
from app.memory import MemoryExtractor, build_memory_extractor
from app.providers import ChatProvider, build_provider
from app.vectors import VectorStore, build_vector_store


def create_app(
    settings: Settings | None = None,
    provider: ChatProvider | None = None,
    memory_extractor: MemoryExtractor | None = None,
    embedder: EmbeddingProvider | None = None,
    vector_store: VectorStore | None = None,
) -> FastAPI:
    """Build the FastAPI application.

    Stops with a clear message when a required setting is missing or wrong.
    Without a memory_extractor, embedder or vector_store, each is chosen from
    the settings.
    """
    settings = settings or get_settings()
    engine = create_engine(settings.require_database_url())

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield
        await engine.dispose()

    application = FastAPI(title="eRecall API", lifespan=lifespan)
    application.state.settings = settings
    application.state.engine = engine
    application.state.session_factory = create_session_factory(engine)
    application.state.vector_store = vector_store or build_vector_store(
        settings, application.state.session_factory
    )
    application.state.provider = provider or build_provider(settings)
    application.state.embedder = embedder or build_embedding_provider(settings)
    application.state.memory_extractor = memory_extractor or build_memory_extractor(
        settings, application.state.provider
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
    )

    @application.get("/health")
    def health() -> dict[str, str]:
        """Report that the service is running."""
        return {"status": "ok"}

    application.include_router(conversations_router)
    application.include_router(memories_router)

    return application


app = create_app()
