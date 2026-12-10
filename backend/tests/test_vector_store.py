import uuid

import pytest
from fastapi import FastAPI
from sqlalchemy import text

from app.config import ConfigurationError, Settings
from app.main import create_app
from app.vectors import PgVectorStore, VectorStore, build_vector_store
from tests.helpers import add_memories, axis, between, local_user_id


@pytest.fixture
def store(app: FastAPI) -> VectorStore:
    built: VectorStore = app.state.vector_store
    assert isinstance(built, PgVectorStore)
    return built


async def _other_user(app: FastAPI) -> uuid.UUID:
    async with app.state.engine.begin() as connection:
        user_id: uuid.UUID = (
            await connection.execute(
                text("INSERT INTO users (display_name) VALUES ('Other user') RETURNING id")
            )
        ).scalar_one()
    return user_id


async def _remove_user(app: FastAPI, user_id: uuid.UUID) -> None:
    async with app.state.engine.begin() as connection:
        await connection.execute(text("DELETE FROM users WHERE id = :id"), {"id": user_id})


async def test_upsert_and_search_most_similar_first(app: FastAPI, store: VectorStore) -> None:
    user_id = await local_user_id(app)
    _, (near, middle, far) = await add_memories(app, user_id, ["near", "middle", "far"])
    await store.upsert(far.id, user_id, "active", "test-model", between(0, 1, 0.4))
    await store.upsert(near.id, user_id, "active", "test-model", between(0, 1, 0.95))
    await store.upsert(middle.id, user_id, "active", "test-model", between(0, 1, 0.7))

    hits = await store.search(user_id, axis(0), limit=5, min_similarity=0.0)

    assert [memory_id for memory_id, _ in hits] == [near.id, middle.id, far.id]
    assert [round(similarity, 4) for _, similarity in hits] == [0.95, 0.7, 0.4]


async def test_upsert_replaces_the_vector(app: FastAPI, store: VectorStore) -> None:
    user_id = await local_user_id(app)
    _, (memory,) = await add_memories(app, user_id, ["one"])
    await store.upsert(memory.id, user_id, "active", "test-model", axis(1))
    await store.upsert(memory.id, user_id, "active", "test-model", axis(0))

    hits = await store.search(user_id, axis(0), limit=5, min_similarity=0.9)

    assert [memory_id for memory_id, _ in hits] == [memory.id]


async def test_search_respects_limit_and_threshold(app: FastAPI, store: VectorStore) -> None:
    user_id = await local_user_id(app)
    _, memories = await add_memories(app, user_id, ["a", "b", "c"])
    for memory, weight in zip(memories, [0.9, 0.8, 0.2], strict=True):
        await store.upsert(memory.id, user_id, "active", "test-model", between(0, 1, weight))

    limited = await store.search(user_id, axis(0), limit=2, min_similarity=0.0)
    above = await store.search(user_id, axis(0), limit=5, min_similarity=0.5)

    assert [memory_id for memory_id, _ in limited] == [memories[0].id, memories[1].id]
    assert [memory_id for memory_id, _ in above] == [memories[0].id, memories[1].id]


async def test_search_only_returns_the_users_own_memories(app: FastAPI, store: VectorStore) -> None:
    user_id = await local_user_id(app)
    other_id = await _other_user(app)
    try:
        _, (mine,) = await add_memories(app, user_id, ["mine"])
        _, (theirs,) = await add_memories(app, other_id, ["theirs"])
        await store.upsert(mine.id, user_id, "active", "test-model", axis(0))
        await store.upsert(theirs.id, other_id, "active", "test-model", axis(0))

        my_hits = await store.search(user_id, axis(0), limit=5, min_similarity=0.0)
        their_hits = await store.search(other_id, axis(0), limit=5, min_similarity=0.0)

        assert [memory_id for memory_id, _ in my_hits] == [mine.id]
        assert [memory_id for memory_id, _ in their_hits] == [theirs.id]
    finally:
        await _remove_user(app, other_id)


async def test_set_status_hides_and_shows_a_memory(app: FastAPI, store: VectorStore) -> None:
    user_id = await local_user_id(app)
    _, (memory,) = await add_memories(app, user_id, ["one"])
    await store.upsert(memory.id, user_id, "active", "test-model", axis(0))

    await store.set_status(memory.id, "archived")
    hidden = await store.search(user_id, axis(0), limit=5, min_similarity=0.0)
    await store.set_status(memory.id, "active")
    shown = await store.search(user_id, axis(0), limit=5, min_similarity=0.0)

    assert hidden == []
    assert [memory_id for memory_id, _ in shown] == [memory.id]


async def test_delete_removes_the_vector(app: FastAPI, store: VectorStore) -> None:
    user_id = await local_user_id(app)
    _, (memory,) = await add_memories(app, user_id, ["one"])
    await store.upsert(memory.id, user_id, "active", "test-model", axis(0))

    await store.delete(memory.id)
    await store.delete(memory.id)

    assert await store.search(user_id, axis(0), limit=5, min_similarity=0.0) == []
    assert await store.stored_ids([memory.id]) == set()


async def test_deleting_a_conversation_removes_its_vectors(
    app: FastAPI, store: VectorStore
) -> None:
    user_id = await local_user_id(app)
    removed_id, (removed,) = await add_memories(app, user_id, ["removed"])
    _, (kept,) = await add_memories(app, user_id, ["kept"])
    await store.upsert(removed.id, user_id, "active", "test-model", axis(0))
    await store.upsert(kept.id, user_id, "active", "test-model", axis(0))

    async with app.state.engine.begin() as connection:
        await connection.execute(
            text("DELETE FROM conversations WHERE id = :id"), {"id": removed_id}
        )

    assert await store.stored_ids([removed.id, kept.id]) == {kept.id}
    hits = await store.search(user_id, axis(0), limit=5, min_similarity=0.0)
    assert [memory_id for memory_id, _ in hits] == [kept.id]


async def test_wrong_vector_size_is_rejected(app: FastAPI, store: VectorStore) -> None:
    user_id = await local_user_id(app)
    _, (memory,) = await add_memories(app, user_id, ["one"])

    with pytest.raises(ValueError, match="1536 dimensions"):
        await store.upsert(memory.id, user_id, "active", "test-model", [1.0, 0.0])


def test_unknown_vector_store_fails_at_startup(test_database_url: str) -> None:
    settings = Settings(
        _env_file=None,  # type: ignore[call-arg]
        database_url=test_database_url,
        vector_store="qdrant",
    )

    with pytest.raises(ConfigurationError) as error:
        create_app(settings)

    assert str(error.value) == (
        'ERECALL_VECTOR_STORE is "qdrant", which is not a supported vector store. '
        'Supported values: "pgvector".'
    )


def test_pgvector_is_the_default_store(app: FastAPI) -> None:
    settings = Settings(_env_file=None)  # type: ignore[call-arg]

    assert settings.vector_store == "pgvector"
    assert isinstance(build_vector_store(settings, app.state.session_factory), PgVectorStore)
