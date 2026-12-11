"""Shared fixtures. The database tests run against ERECALL_TEST_DATABASE_URL."""

from collections.abc import AsyncIterator, Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from app.config import Settings
from app.main import create_app
from app.providers import ChatProvider, FakeChatProvider

BACKEND_DIR = Path(__file__).resolve().parent.parent
CLEAR_TABLES = "TRUNCATE memory_embeddings, memories, messages, conversations"


def _test_database_url() -> str:
    url = Settings().test_database_url
    if url is None:
        pytest.exit(
            "ERECALL_TEST_DATABASE_URL is not set. Add it to backend/.env or the environment.",
            returncode=2,
        )
    return url


@pytest.fixture(scope="session")
def test_database_url() -> str:
    return _test_database_url()


@pytest.fixture(scope="session", autouse=True)
def migrated_database(test_database_url: str) -> Iterator[None]:
    """Bring the test database to the latest migration once per test run."""
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.attributes["database_url"] = test_database_url
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")
    yield


@pytest.fixture
def test_settings(test_database_url: str) -> Settings:
    return Settings(
        database_url=test_database_url,
        llm_provider="fake",
        fake_stream_delay_ms=0,
        otel_enabled=False,
    )


def build_app(settings: Settings, provider: ChatProvider | None = None) -> FastAPI:
    return create_app(settings, provider=provider or FakeChatProvider())


async def _clear_tables(application: FastAPI) -> None:
    async with application.state.engine.begin() as connection:
        await connection.execute(text(CLEAR_TABLES))


@pytest.fixture
async def app(test_settings: Settings) -> AsyncIterator[FastAPI]:
    """An app backed by the test database, with empty tables."""
    application = build_app(test_settings)
    await _clear_tables(application)
    yield application
    await _clear_tables(application)
    await application.state.engine.dispose()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://127.0.0.1") as c:
        yield c
