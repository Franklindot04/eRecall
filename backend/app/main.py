"""FastAPI application for eRecall."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.auth import AuthProvider, build_auth_provider
from app.config import Settings, get_settings
from app.conversations import router as conversations_router
from app.db.session import create_engine, create_session_factory
from app.embeddings import EmbeddingProvider, build_embedding_provider
from app.guests import router as guests_router
from app.memories import router as memories_router
from app.memory import (
    MemoryExtractor,
    MemoryReconciler,
    build_memory_extractor,
    build_memory_reconciler,
)
from app.observability import (
    RequestLogMiddleware,
    TracedChatProvider,
    TracedEmbeddingProvider,
    instrument_app,
    setup_logging,
    setup_telemetry,
)
from app.profile import router as profile_router
from app.providers import ChatProvider, build_provider
from app.vectors import VectorStore, build_vector_store


def create_app(
    settings: Settings | None = None,
    provider: ChatProvider | None = None,
    memory_extractor: MemoryExtractor | None = None,
    embedder: EmbeddingProvider | None = None,
    vector_store: VectorStore | None = None,
    memory_reconciler: MemoryReconciler | None = None,
    auth_provider: AuthProvider | None = None,
) -> FastAPI:
    """Build the FastAPI application.

    Stops with a clear message when a required setting is missing or wrong.
    Without a memory_extractor, embedder, vector_store, memory_reconciler or
    auth_provider, each is chosen from the settings. The chat and embedding providers are
    wrapped so each call gets a span and failures are counted. Logs are JSON
    lines. With ERECALL_OTEL_ENABLED, traces and metrics are sent to
    ERECALL_OTEL_ENDPOINT.
    """
    settings = settings or get_settings()
    auth_provider = auth_provider or build_auth_provider(settings)
    setup_logging()
    telemetry = setup_telemetry(settings)
    engine = create_engine(settings.require_database_url())

    @asynccontextmanager
    async def lifespan(running: FastAPI) -> AsyncIterator[None]:
        yield
        # Streamed replies still being written or stored get a short while to finish.
        tasks: set[asyncio.Task[None]] = running.state.reply_tasks
        if tasks:
            await asyncio.wait(tasks, timeout=10)
        await engine.dispose()
        if telemetry is not None:
            telemetry.shutdown()

    application = FastAPI(title="eRecall API", lifespan=lifespan)
    application.state.settings = settings
    application.state.auth_provider = auth_provider
    application.state.engine = engine
    application.state.session_factory = create_session_factory(engine)
    # Tasks writing streamed replies. Each removes itself when it ends.
    application.state.reply_tasks = set()
    application.state.vector_store = vector_store or build_vector_store(
        settings, application.state.session_factory
    )
    application.state.provider = TracedChatProvider(provider or build_provider(settings))
    application.state.embedder = TracedEmbeddingProvider(
        embedder or build_embedding_provider(settings)
    )
    application.state.memory_extractor = memory_extractor or build_memory_extractor(
        settings, application.state.provider
    )
    application.state.memory_reconciler = memory_reconciler or build_memory_reconciler(
        settings, application.state.provider
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
        expose_headers=["Content-Disposition"],
    )

    application.add_middleware(RequestLogMiddleware)
    if telemetry is not None:
        instrument_app(application, engine)

    @application.get("/health")
    def health() -> dict[str, str]:
        """Report that the service is running."""
        return {"status": "ok"}

    application.include_router(guests_router)
    application.include_router(conversations_router)
    application.include_router(memories_router)
    application.include_router(profile_router)

    return application


app = create_app()
