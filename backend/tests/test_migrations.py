import asyncio

from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from tests.conftest import BACKEND_DIR


def _config(database_url: str) -> Config:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.attributes["database_url"] = database_url
    config.attributes["configure_logger"] = False
    return config


async def _column(database_url: str, table: str, name: str) -> tuple[str, str, str] | None:
    engine = create_async_engine(database_url)
    try:
        async with engine.connect() as connection:
            row = (
                await connection.execute(
                    text(
                        "SELECT data_type, is_nullable, column_default "
                        "FROM information_schema.columns "
                        "WHERE table_name = :table AND column_name = :name"
                    ),
                    {"table": table, "name": name},
                )
            ).one_or_none()
            return None if row is None else (row[0], row[1], row[2])
    finally:
        await engine.dispose()


async def _memory_column(database_url: str, name: str) -> tuple[str, str, str] | None:
    return await _column(database_url, "memories", name)


async def _revision(database_url: str) -> str:
    engine = create_async_engine(database_url)
    try:
        async with engine.connect() as connection:
            version: str = (
                await connection.execute(text("SELECT version_num FROM alembic_version"))
            ).scalar_one()
            return version
    finally:
        await engine.dispose()


HEAD = "0007"
BOOLEAN_FALSE = ("boolean", "NO", "false")


def test_migration_0004_upgrades_and_downgrades(test_database_url: str) -> None:
    config = _config(test_database_url)
    try:
        assert asyncio.run(_revision(test_database_url)) == HEAD
        assert asyncio.run(_memory_column(test_database_url, "edited")) == BOOLEAN_FALSE

        command.downgrade(config, "0003")
        assert asyncio.run(_revision(test_database_url)) == "0003"
        assert asyncio.run(_memory_column(test_database_url, "edited")) is None
    finally:
        command.upgrade(config, "head")

    assert asyncio.run(_revision(test_database_url)) == HEAD
    assert asyncio.run(_memory_column(test_database_url, "edited")) == BOOLEAN_FALSE


def test_migration_0005_upgrades_and_downgrades(test_database_url: str) -> None:
    config = _config(test_database_url)
    column = "applies_to_every_reply"
    try:
        assert asyncio.run(_revision(test_database_url)) == HEAD
        assert asyncio.run(_memory_column(test_database_url, column)) == BOOLEAN_FALSE

        command.downgrade(config, "0004")
        assert asyncio.run(_revision(test_database_url)) == "0004"
        assert asyncio.run(_memory_column(test_database_url, column)) is None
        assert asyncio.run(_memory_column(test_database_url, "edited")) == BOOLEAN_FALSE
    finally:
        command.upgrade(config, "head")

    assert asyncio.run(_revision(test_database_url)) == HEAD
    assert asyncio.run(_memory_column(test_database_url, column)) == BOOLEAN_FALSE


def test_migration_0006_upgrades_and_downgrades(test_database_url: str) -> None:
    config = _config(test_database_url)
    try:
        assert asyncio.run(_revision(test_database_url)) == HEAD
        assert asyncio.run(_column(test_database_url, "messages", "stopped")) == BOOLEAN_FALSE

        command.downgrade(config, "0005")
        assert asyncio.run(_revision(test_database_url)) == "0005"
        assert asyncio.run(_column(test_database_url, "messages", "stopped")) is None
        assert (
            asyncio.run(_memory_column(test_database_url, "applies_to_every_reply"))
            == BOOLEAN_FALSE
        )
    finally:
        command.upgrade(config, "head")

    assert asyncio.run(_revision(test_database_url)) == HEAD
    assert asyncio.run(_column(test_database_url, "messages", "stopped")) == BOOLEAN_FALSE


USER_COLUMNS = {
    "auth_subject": ("character varying", "YES", None),
    "email": ("character varying", "YES", None),
    "is_guest": BOOLEAN_FALSE,
    "guest_token_hash": ("character varying", "YES", None),
    "last_seen_at": ("timestamp with time zone", "YES", None),
}


async def _unique_constraints(database_url: str) -> set[str]:
    engine = create_async_engine(database_url)
    try:
        async with engine.connect() as connection:
            rows = await connection.execute(
                text(
                    "SELECT constraint_name FROM information_schema.table_constraints "
                    "WHERE table_name = 'users' AND constraint_type = 'UNIQUE'"
                )
            )
            return {row[0] for row in rows}
    finally:
        await engine.dispose()


async def _local_user(database_url: str) -> tuple[object, ...]:
    engine = create_async_engine(database_url)
    try:
        async with engine.connect() as connection:
            row = (
                await connection.execute(
                    text(
                        "SELECT id, display_name, created_at FROM users "
                        "ORDER BY created_at, id LIMIT 1"
                    )
                )
            ).one()
            return tuple(row)
    finally:
        await engine.dispose()


def _user_columns(database_url: str) -> dict[str, tuple[str, str, str] | None]:
    return {name: asyncio.run(_column(database_url, "users", name)) for name in USER_COLUMNS}


def test_migration_0007_upgrades_and_downgrades(test_database_url: str) -> None:
    config = _config(test_database_url)
    local_before = asyncio.run(_local_user(test_database_url))
    keys = {"users_auth_subject_key", "users_guest_token_hash_key"}
    try:
        assert asyncio.run(_revision(test_database_url)) == HEAD
        assert _user_columns(test_database_url) == USER_COLUMNS
        assert keys <= asyncio.run(_unique_constraints(test_database_url))

        command.downgrade(config, "0006")
        assert asyncio.run(_revision(test_database_url)) == "0006"
        assert set(_user_columns(test_database_url).values()) == {None}
        assert not keys & asyncio.run(_unique_constraints(test_database_url))
        assert asyncio.run(_column(test_database_url, "messages", "stopped")) == BOOLEAN_FALSE
        assert asyncio.run(_local_user(test_database_url)) == local_before
    finally:
        command.upgrade(config, "head")

    assert asyncio.run(_revision(test_database_url)) == HEAD
    assert _user_columns(test_database_url) == USER_COLUMNS
    assert asyncio.run(_local_user(test_database_url)) == local_before
