"""FastAPI application for eRecall."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import Settings, get_settings
from app.conversations import router as conversations_router
from app.db.session import create_engine, create_session_factory
from app.providers import ChatProvider, build_provider


def create_app(settings: Settings | None = None, provider: ChatProvider | None = None) -> FastAPI:
    """Build the FastAPI application.

    Stops with a clear message when a required setting is missing.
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
    application.state.provider = provider or build_provider(settings)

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

    return application


app = create_app()
