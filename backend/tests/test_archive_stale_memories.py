import uuid
from datetime import UTC, datetime, timedelta

from fastapi import FastAPI
from sqlalchemy import select, text

from app.db.models import Memory
from app.maintenance.archive_stale_memories import archive_stale_memories
from app.vectors import VectorStore
from app.vectors.pgvector import MemoryEmbedding
from tests.helpers import add_memories, axis, local_user_id

DAYS = 90


async def _setup(app: FastAPI) -> dict[str, uuid.UUID]:
    """Store one memory per case, give each a vector, and age the old ones."""
    user_id = await local_user_id(app)
    names = ["old_event", "recent_event", "old_fact", "old_preference", "old_goal", "edited_event"]
    _, memories = await add_memories(app, user_id, names)
    by_name = {name: memory.id for name, memory in zip(names, memories, strict=True)}
    kinds = {
        "old_event": "event",
        "recent_event": "event",
        "old_fact": "fact",
        "old_preference": "preference",
        "old_goal": "goal",
        "edited_event": "event",
    }
    old = datetime.now(UTC) - timedelta(days=DAYS + 1)
    recent = datetime.now(UTC) - timedelta(days=DAYS - 1)
    async with app.state.engine.begin() as connection:
        for name, memory_id in by_name.items():
            await connection.execute(
                text(
                    "UPDATE memories SET type = :type, updated_at = :at, edited = :edited "
                    "WHERE id = :id"
                ),
                {
                    "type": kinds[name],
                    "at": recent if name == "recent_event" else old,
                    "edited": name == "edited_event",
                    "id": memory_id,
                },
            )
    store: VectorStore = app.state.vector_store
    for index, memory_id in enumerate(by_name.values()):
        await store.upsert(memory_id, user_id, "active", "test-model", axis(index))
    return by_name


async def _statuses(app: FastAPI) -> tuple[dict[uuid.UUID, str], dict[uuid.UUID, str]]:
    async with app.state.session_factory() as session:
        memories = {m.id: m.status for m in await session.scalars(select(Memory))}
        vectors = {v.memory_id: v.status for v in await session.scalars(select(MemoryEmbedding))}
    return memories, vectors


async def test_only_old_unedited_events_are_archived(app: FastAPI) -> None:
    ids = await _setup(app)

    count = await archive_stale_memories(app.state.session_factory, app.state.vector_store, DAYS)

    assert count == 1
    memories, vectors = await _statuses(app)
    expected = {memory_id: "active" for memory_id in ids.values()}
    expected[ids["old_event"]] = "archived"
    assert memories == expected
    assert vectors == expected


async def test_archiving_twice_changes_nothing_more(app: FastAPI) -> None:
    await _setup(app)
    await archive_stale_memories(app.state.session_factory, app.state.vector_store, DAYS)

    again = await archive_stale_memories(app.state.session_factory, app.state.vector_store, DAYS)

    assert again == 0


async def test_dry_run_counts_without_changing_anything(app: FastAPI) -> None:
    await _setup(app)
    before = await _statuses(app)

    count = await archive_stale_memories(
        app.state.session_factory, app.state.vector_store, DAYS, dry_run=True
    )

    assert count == 1
    assert await _statuses(app) == before


async def test_a_shorter_limit_reaches_the_recent_event(app: FastAPI) -> None:
    ids = await _setup(app)

    count = await archive_stale_memories(
        app.state.session_factory, app.state.vector_store, DAYS - 2
    )

    assert count == 2
    memories, _ = await _statuses(app)
    assert memories[ids["recent_event"]] == "archived"
    assert memories[ids["edited_event"]] == "active"
