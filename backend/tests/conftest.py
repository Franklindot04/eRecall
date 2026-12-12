"""Shared fixtures. The database tests run against ERECALL_TEST_DATABASE_URL."""

import asyncio
from collections.abc import AsyncIterator, Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine

from app.config import Settings
from app.main import create_app
from app.providers import ChatProvider, FakeChatProvider

BACKEND_DIR = Path(__file__).resolve().parent.parent
CLEAR_TABLES = "TRUNCATE memory_embeddings, memories, messages, conversations"

# The tests sign in with the fake auth provider as the local user, the oldest
# user, which is given this subject before each test.
TEST_SUBJECT = "local-tester"
TEST_EMAIL = "tester@example.com"
AUTH_HEADERS = {"Authorization": f"Bearer fake:{TEST_SUBJECT}:{TEST_EMAIL}"}
# Every other user (second accounts, guests) is removed, and the local user is
# given back the test subject and the placeholder name.
RESET_USERS = (
    "DELETE FROM users WHERE id <> (SELECT id FROM users ORDER BY created_at, id LIMIT 1)",
    "UPDATE users SET display_name = 'Local user', auth_subject = :subject, email = :email, "
    "is_guest = false, "
    "guest_token_hash = NULL, last_seen_at = NULL "
    "WHERE id = (SELECT id FROM users ORDER BY created_at, id LIMIT 1)",
)


def auth_headers(subject: str, email: str) -> dict[str, str]:
    """Headers that sign in another made-up account with the fake provider."""
    return {"Authorization": f"Bearer fake:{subject}:{email}"}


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
    asyncio.run(_reset_users(test_database_url))
    yield


async def _reset_users(database_url: str) -> None:
    engine = create_async_engine(database_url)
    try:
        async with engine.begin() as connection:
            await _run_reset(connection)
    finally:
        await engine.dispose()


async def _run_reset(connection: AsyncConnection) -> None:
    await connection.execute(text(RESET_USERS[0]))
    await connection.execute(text(RESET_USERS[1]), {"subject": TEST_SUBJECT, "email": TEST_EMAIL})


@pytest.fixture
def test_settings(test_database_url: str) -> Settings:
    return Settings(
        database_url=test_database_url,
        llm_provider="fake",
        fake_stream_delay_ms=0,
        otel_enabled=False,
        # Set here so values in backend/.env never change what the tests see.
        auth_provider="fake",
        auth_issuer=None,
        claim_local_data=False,
        guest_daily_messages=20,
        guest_retention_hours=24,
    )


def build_app(settings: Settings, provider: ChatProvider | None = None) -> FastAPI:
    return create_app(settings, provider=provider or FakeChatProvider())


async def _clear_tables(application: FastAPI) -> None:
    async with application.state.engine.begin() as connection:
        await connection.execute(text(CLEAR_TABLES))
        await _run_reset(connection)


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
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://127.0.0.1", headers=AUTH_HEADERS
    ) as c:
        yield c
