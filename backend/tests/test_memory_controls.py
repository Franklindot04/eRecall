import json
import uuid
from collections.abc import AsyncIterator, Sequence

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, text

from app.config import Settings
from app.db.models import Memory, Message
from app.embeddings import fake_embedding
from app.main import create_app
from app.vectors import PgVectorStore
from app.vectors.pgvector import MemoryEmbedding
from tests.conftest import AUTH_HEADERS, CLEAR_TABLES

TEA = "The user likes green tea."


class RecordingStore(PgVectorStore):
    """The pgvector store, recording which memories were deleted or changed status."""

    def __init__(self, *args: object, **kwargs: object) -> None:
        super().__init__(*args, **kwargs)  # type: ignore[arg-type]
        self.deleted: list[uuid.UUID] = []
        self.statuses: list[tuple[uuid.UUID, str]] = []

    async def delete(self, memory_id: uuid.UUID) -> None:
        self.deleted.append(memory_id)
        await super().delete(memory_id)

    async def set_status(self, memory_id: uuid.UUID, status: str) -> None:
        self.statuses.append((memory_id, status))
        await super().set_status(memory_id, status)


@pytest.fixture
async def recording(test_settings: Settings) -> AsyncIterator[tuple[AsyncClient, RecordingStore]]:
    application = create_app(test_settings)
    store = RecordingStore(application.state.session_factory)
    application.state.vector_store = store
    async with application.state.engine.begin() as connection:
        await connection.execute(text(CLEAR_TABLES))
    try:
        async with AsyncClient(
            transport=ASGITransport(app=application),
            base_url="http://127.0.0.1",
            headers=AUTH_HEADERS,
        ) as client:
            yield client, store
    finally:
        async with application.state.engine.begin() as connection:
            await connection.execute(text(CLEAR_TABLES))
        await application.state.engine.dispose()


async def _send(client: AsyncClient, conversation_id: str, content: str) -> None:
    response = await client.post(
        f"/conversations/{conversation_id}/messages", json={"content": content}
    )
    assert response.status_code == 201


async def _memory(client: AsyncClient, content: str) -> tuple[str, dict[str, object]]:
    """Create a conversation, send content, and return its id and the one memory found."""
    conversation_id: str = (await client.post("/conversations")).json()["id"]
    await _send(client, conversation_id, content)
    memories = (await client.get("/memories", params={"conversation_id": conversation_id})).json()
    assert len(memories) == 1
    memory: dict[str, object] = memories[0]
    return conversation_id, memory


async def _stored_vector(
    store: PgVectorStore, memory_id: str
) -> tuple[str, Sequence[float]] | None:
    async with store._session_factory() as session:
        row = await session.get(MemoryEmbedding, uuid.UUID(memory_id))
        if row is None:
            return None
        return row.status, list(row.embedding)


async def test_list_filters_by_status(client: AsyncClient) -> None:
    _, tea = await _memory(client, "I like green tea")
    _, swim = await _memory(client, "I want to learn to swim")
    response = await client.patch(f"/memories/{swim['id']}", json={"status": "archived"})
    assert response.status_code == 200

    active = (await client.get("/memories")).json()
    explicit_active = (await client.get("/memories", params={"status": "active"})).json()
    archived = (await client.get("/memories", params={"status": "archived"})).json()
    every = (await client.get("/memories", params={"status": "all"})).json()

    assert [m["id"] for m in active] == [tea["id"]]
    assert explicit_active == active
    assert [m["id"] for m in archived] == [swim["id"]]
    assert [m["id"] for m in every] == [swim["id"], tea["id"]]
    assert (await client.get("/memories", params={"status": "gone"})).status_code == 422


async def test_list_returns_source_title_edited_and_updated_at(client: AsyncClient) -> None:
    conversation_id, memory = await _memory(client, "I like green tea")

    assert memory["conversation_id"] == conversation_id
    assert memory["conversation_title"] == "I like green tea"
    assert memory["edited"] is False
    assert isinstance(memory["updated_at"], str)


async def test_editing_content_re_embeds_and_marks_edited(
    recording: tuple[AsyncClient, RecordingStore],
) -> None:
    client, store = recording
    _, memory = await _memory(client, "I like green tea")
    memory_id = str(memory["id"])

    response = await client.patch(
        f"/memories/{memory_id}", json={"content": "  The user likes oolong tea.  "}
    )

    assert response.status_code == 200
    body = response.json()
    assert body["content"] == "The user likes oolong tea."
    assert body["edited"] is True
    assert body["confidence"] == 1.0
    assert body["type"] == "preference"
    assert body["status"] == "active"
    assert body["updated_at"] >= memory["updated_at"]
    stored = await _stored_vector(store, memory_id)
    assert stored is not None
    status, vector = stored
    assert status == "active"
    assert [round(v, 5) for v in vector] == [
        round(v, 5) for v in fake_embedding("The user likes oolong tea.")
    ]


async def test_editing_type_marks_edited_and_keeps_the_vector(
    recording: tuple[AsyncClient, RecordingStore],
) -> None:
    client, store = recording
    _, memory = await _memory(client, "I like green tea")
    memory_id = str(memory["id"])
    before = await _stored_vector(store, memory_id)

    response = await client.patch(f"/memories/{memory_id}", json={"type": "fact"})

    body = response.json()
    assert response.status_code == 200
    assert (body["type"], body["content"], body["edited"], body["confidence"]) == (
        "fact",
        TEA,
        True,
        1.0,
    )
    assert await _stored_vector(store, memory_id) == before


async def test_archive_and_restore_follow_in_the_vector_store(
    recording: tuple[AsyncClient, RecordingStore],
) -> None:
    client, store = recording
    _, memory = await _memory(client, "I like green tea")
    memory_id = str(memory["id"])

    archived = await client.patch(f"/memories/{memory_id}", json={"status": "archived"})
    assert archived.status_code == 200
    assert archived.json()["status"] == "archived"
    assert archived.json()["edited"] is False
    stored = await _stored_vector(store, memory_id)
    assert stored is not None and stored[0] == "archived"
    assert (await client.get("/memories")).json() == []

    restored = await client.patch(f"/memories/{memory_id}", json={"status": "active"})
    assert restored.json()["status"] == "active"
    stored = await _stored_vector(store, memory_id)
    assert stored is not None and stored[0] == "active"
    assert store.statuses == [
        (uuid.UUID(memory_id), "archived"),
        (uuid.UUID(memory_id), "active"),
    ]


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"content": ""},
        {"content": "x" * 501},
        {"type": "mood"},
        {"status": "gone"},
        {"content": None},
        {"confidence": 0.5},
    ],
)
async def test_invalid_edits_are_rejected(client: AsyncClient, body: dict[str, object]) -> None:
    _, memory = await _memory(client, "I like green tea")

    response = await client.patch(f"/memories/{memory['id']}", json=body)

    assert response.status_code == 422


async def test_deleting_a_memory_removes_its_vector(
    recording: tuple[AsyncClient, RecordingStore],
) -> None:
    client, store = recording
    _, memory = await _memory(client, "I like green tea")
    memory_id = str(memory["id"])

    response = await client.delete(f"/memories/{memory_id}")

    assert response.status_code == 204
    assert store.deleted == [uuid.UUID(memory_id)]
    assert await _stored_vector(store, memory_id) is None
    assert (await client.get("/memories", params={"status": "all"})).json() == []
    assert (await client.delete(f"/memories/{memory_id}")).status_code == 404


async def test_unknown_or_other_users_memories_are_not_found(
    app: FastAPI, client: AsyncClient
) -> None:
    async with app.state.engine.begin() as connection:
        other_id = (
            await connection.execute(
                text("INSERT INTO users (display_name) VALUES ('Other user') RETURNING id")
            )
        ).scalar_one()
        conversation_id = (
            await connection.execute(
                text("INSERT INTO conversations (user_id) VALUES (:u) RETURNING id"),
                {"u": other_id},
            )
        ).scalar_one()
        message_id = (
            await connection.execute(
                text(
                    "INSERT INTO messages (conversation_id, role, content) "
                    "VALUES (:c, 'user', 'theirs') RETURNING id"
                ),
                {"c": conversation_id},
            )
        ).scalar_one()
        theirs = (
            await connection.execute(
                text(
                    "INSERT INTO memories (user_id, source_message_id, type, content, confidence)"
                    " VALUES (:u, :m, 'fact', 'Their memory.', 0.9) RETURNING id"
                ),
                {"u": other_id, "m": message_id},
            )
        ).scalar_one()
    try:
        for memory_id in (str(uuid.uuid4()), str(theirs)):
            patched = await client.patch(f"/memories/{memory_id}", json={"type": "goal"})
            deleted = await client.delete(f"/memories/{memory_id}")
            assert patched.status_code == 404
            assert deleted.status_code == 404
        assert (await client.get("/memories", params={"status": "all"})).json() == []
        export = (await client.get("/memories/export")).json()
        assert export == {"memories": []}
        missing = await client.delete(f"/conversations/{conversation_id}")
        assert missing.status_code == 404
    finally:
        async with app.state.engine.begin() as connection:
            await connection.execute(text("DELETE FROM users WHERE id = :id"), {"id": other_id})


async def test_export_holds_every_memory_without_vectors(client: AsyncClient) -> None:
    tea_conversation, tea = await _memory(client, "I like green tea")
    _, swim = await _memory(client, "I want to learn to swim")
    await client.patch(f"/memories/{swim['id']}", json={"status": "archived"})
    await client.patch(f"/memories/{tea['id']}", json={"content": "The user likes oolong."})

    response = await client.get("/memories/export")

    assert response.status_code == 200
    assert response.headers["content-type"] == "application/json"
    assert response.headers["content-disposition"] == 'attachment; filename="erecall-memories.json"'
    body = json.loads(response.content)
    assert list(body) == ["memories"]
    items = body["memories"]
    assert [item["id"] for item in items] == [swim["id"], tea["id"]]
    assert set(items[0]) == {
        "id",
        "type",
        "content",
        "confidence",
        "status",
        "edited",
        "applies_to_every_reply",
        "created_at",
        "updated_at",
        "source_message_id",
        "source_message_text",
        "conversation_id",
        "conversation_title",
    }
    assert items[0]["status"] == "archived"
    tea_item = items[1]
    assert tea_item["content"] == "The user likes oolong."
    assert tea_item["edited"] is True
    assert tea_item["confidence"] == 1.0
    assert tea_item["type"] == "preference"
    assert tea_item["source_message_text"] == "I like green tea"
    assert tea_item["conversation_id"] == tea_conversation
    assert tea_item["conversation_title"] == "I like green tea"
    assert "embedding" not in response.text
    assert "vector" not in response.text


async def test_deleting_a_conversation_removes_messages_memories_and_vectors(
    recording: tuple[AsyncClient, RecordingStore],
) -> None:
    client, store = recording
    removed_id, removed = await _memory(client, "I like green tea")
    kept_id, kept = await _memory(client, "I want to learn to swim")

    response = await client.delete(f"/conversations/{removed_id}")

    assert response.status_code == 204
    assert response.content == b""
    assert store.deleted == [uuid.UUID(str(removed["id"]))]
    assert await _stored_vector(store, str(removed["id"])) is None
    assert await _stored_vector(store, str(kept["id"])) is not None
    assert (await client.get(f"/conversations/{removed_id}")).status_code == 404
    assert [c["id"] for c in (await client.get("/conversations")).json()] == [kept_id]
    every = (await client.get("/memories", params={"status": "all"})).json()
    assert [m["id"] for m in every] == [kept["id"]]
    async with store._session_factory() as session:
        left = await session.scalar(
            select(func.count())
            .select_from(Message)
            .where(Message.conversation_id == uuid.UUID(removed_id))
        )
        memories = await session.scalar(select(func.count()).select_from(Memory))
    assert left == 0
    assert memories == 1
    assert (await client.delete(f"/conversations/{removed_id}")).status_code == 404


async def test_cors_allows_patch_and_delete(client: AsyncClient) -> None:
    for method in ("PATCH", "DELETE"):
        response = await client.options(
            "/memories/x",
            headers={
                "Origin": "http://127.0.0.1:3000",
                "Access-Control-Request-Method": method,
            },
        )
        assert response.status_code == 200
        assert method in response.headers["access-control-allow-methods"]
