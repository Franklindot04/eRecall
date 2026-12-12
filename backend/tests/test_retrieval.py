import logging
import uuid
from collections.abc import AsyncIterator, Sequence

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from app.chat import draft_system_message
from app.config import Settings
from app.db.models import Memory
from app.embeddings import EmbeddingError, FakeEmbeddingProvider
from app.embeddings.reindex import reindex
from app.main import create_app
from app.memory import MEMORY_INSTRUCTION, retrieve_memories
from app.providers import ChatMessage, ChatReply
from app.vectors import VectorStore
from tests.conftest import AUTH_HEADERS, CLEAR_TABLES
from tests.helpers import add_memories, local_user_id

TEA = "The user likes green tea."


class ScriptedProvider:
    """Replies with fixed text and records every request it was sent."""

    def __init__(self) -> None:
        self.requests: list[list[ChatMessage]] = []

    async def reply(self, messages: Sequence[ChatMessage]) -> ChatReply:
        self.requests.append(list(messages))
        return ChatReply(content="Noted.", model="scripted")


class FailingEmbedder:
    model = "failing"

    def __init__(self) -> None:
        self.calls = 0

    async def embed(self, texts: Sequence[str]) -> list[list[float]]:
        self.calls += 1
        raise EmbeddingError("The embedding provider could not be reached.")


class FailingStore:
    """A vector store whose search always fails. Other calls are not expected."""

    async def search(
        self, user_id: uuid.UUID, vector: Sequence[float], limit: int, min_similarity: float
    ) -> list[tuple[uuid.UUID, float]]:
        raise RuntimeError("search is down")


async def _send(client: AsyncClient, conversation_id: str, content: str) -> dict[str, object]:
    response = await client.post(
        f"/conversations/{conversation_id}/messages", json={"content": content}
    )
    assert response.status_code == 201
    body: dict[str, object] = response.json()
    return body


async def _new_conversation(client: AsyncClient) -> str:
    conversation_id: str = (await client.post("/conversations")).json()["id"]
    return conversation_id


# The chat tests below expect exactly the memories that score at least this high
# with the fake embedder, so they set it instead of using the default.
CHAT_TEST_MIN_SIMILARITY = 0.3


@pytest.fixture
def retrieval_settings(test_settings: Settings) -> Settings:
    return test_settings.model_copy(update={"retrieval_min_similarity": CHAT_TEST_MIN_SIMILARITY})


@pytest.fixture
async def scripted(
    retrieval_settings: Settings,
) -> AsyncIterator[tuple[FastAPI, ScriptedProvider]]:
    provider = ScriptedProvider()
    application = create_app(retrieval_settings, provider=provider)
    yield application, provider
    await application.state.engine.dispose()


async def test_extracted_memories_get_vectors(app: FastAPI, client: AsyncClient) -> None:
    conversation_id = await _new_conversation(client)

    await _send(client, conversation_id, "Remember that I like green tea")

    store: VectorStore = app.state.vector_store
    memories = (await client.get("/memories")).json()
    assert [m["content"] for m in memories] == [TEA]
    memory_id = uuid.UUID(memories[0]["id"])
    assert await store.stored_ids([memory_id]) == {memory_id}


async def test_failing_embedder_keeps_the_memory_without_a_vector(
    test_settings: Settings, caplog: pytest.LogCaptureFixture
) -> None:
    embedder = FailingEmbedder()
    application = create_app(test_settings, embedder=embedder)
    try:
        async with AsyncClient(
            transport=ASGITransport(app=application),
            base_url="http://127.0.0.1",
            headers=AUTH_HEADERS,
        ) as client:
            conversation_id = await _new_conversation(client)
            with caplog.at_level(logging.WARNING):
                exchange = await _send(client, conversation_id, "I like a very private thing")
            memories = (await client.get("/memories")).json()

        assert exchange["memories_used"] == []
        assert len(memories) == 1
        memory_id = uuid.UUID(memories[0]["id"])
        store: VectorStore = application.state.vector_store
        assert await store.stored_ids([memory_id]) == set()

        messages = [record.getMessage() for record in caplog.records]
        assert f"Embedding failed for memory {memory_id} (EmbeddingError)" in messages
        assert all("private" not in message for message in messages)
    finally:
        async with application.state.engine.begin() as connection:
            await connection.execute(text(CLEAR_TABLES))
        await application.state.engine.dispose()


async def test_reindex_fills_missing_vectors_then_re_embeds_all(app: FastAPI) -> None:
    user_id = await local_user_id(app)
    _, memories = await add_memories(app, user_id, ["The user likes tea.", "The user swims.", "x"])
    async with app.state.session_factory() as session:
        archived = await session.get(Memory, memories[2].id)
        assert archived is not None
        archived.status = "archived"
        await session.commit()
    store: VectorStore = app.state.vector_store
    embedder = FakeEmbeddingProvider()
    await store.upsert(memories[0].id, user_id, "active", "old-model", [1.0] + [0.0] * 1535)

    missing = await reindex(
        app.state.session_factory, embedder, store, missing_only=True, batch_size=1
    )
    assert (missing.active, missing.embedded, missing.skipped, missing.failed) == (2, 1, 1, 0)
    assert await store.stored_ids([m.id for m in memories]) == {memories[0].id, memories[1].id}

    full = await reindex(app.state.session_factory, embedder, store, batch_size=1)
    assert (full.active, full.embedded, full.skipped, full.failed) == (2, 2, 0, 0)

    async with app.state.engine.connect() as connection:
        models = (
            await connection.execute(
                text("SELECT model FROM memory_embeddings WHERE memory_id = :id"),
                {"id": memories[0].id},
            )
        ).scalar_one()
    assert models == embedder.model


async def test_reindex_counts_failures(app: FastAPI) -> None:
    user_id = await local_user_id(app)
    await add_memories(app, user_id, ["The user likes tea."])

    result = await reindex(
        app.state.session_factory, FailingEmbedder(), app.state.vector_store, missing_only=True
    )

    assert (result.active, result.embedded, result.skipped, result.failed) == (1, 0, 0, 1)


async def test_earlier_memory_is_sent_as_a_system_message(
    scripted: tuple[FastAPI, ScriptedProvider],
) -> None:
    application, provider = scripted
    async with AsyncClient(
        transport=ASGITransport(app=application), base_url="http://127.0.0.1", headers=AUTH_HEADERS
    ) as client:
        first = await _new_conversation(client)
        first_exchange = await _send(client, first, "Remember that I like green tea")
        assert first_exchange["memories_used"] == []
        memory = (await client.get("/memories")).json()[0]

        second = await _new_conversation(client)
        exchange = await _send(client, second, "What drink do I like?")
        stored = (await client.get(f"/conversations/{second}")).json()

    assert exchange["memories_used"] == [
        {"id": memory["id"], "type": "preference", "content": TEA, "applies_to_every_reply": False}
    ]
    sent = provider.requests[-1]
    assert sent == [
        draft_system_message(),
        ChatMessage(role="system", content=f"{MEMORY_INSTRUCTION}\n\n1. {TEA}"),
        ChatMessage(role="user", content="What drink do I like?"),
    ]
    assert [(m["role"], m["content"]) for m in stored["messages"]] == [
        ("user", "What drink do I like?"),
        ("assistant", "Noted."),
    ]


async def test_archived_memories_are_not_retrieved(
    scripted: tuple[FastAPI, ScriptedProvider],
) -> None:
    application, provider = scripted
    async with AsyncClient(
        transport=ASGITransport(app=application), base_url="http://127.0.0.1", headers=AUTH_HEADERS
    ) as client:
        await _send(client, await _new_conversation(client), "Remember that I like green tea")
        async with application.state.engine.begin() as connection:
            await connection.execute(text("UPDATE memories SET status = 'archived'"))

        exchange = await _send(client, await _new_conversation(client), "What drink do I like?")

    assert exchange["memories_used"] == []
    assert [m for m in provider.requests[-1] if m.role == "system"] == [draft_system_message()]


async def test_memories_without_a_vector_are_not_retrieved(app: FastAPI) -> None:
    user_id = await local_user_id(app)
    await add_memories(app, user_id, [TEA])

    async with app.state.session_factory() as session:
        found = await retrieve_memories(
            session,
            FakeEmbeddingProvider(),
            app.state.vector_store,
            user_id,
            "What drink do I like?",
            limit=5,
            min_similarity=0.3,
        )

    assert found == []


async def test_retrieval_returns_memories_in_similarity_order(app: FastAPI) -> None:
    user_id = await local_user_id(app)
    _, memories = await add_memories(
        app,
        user_id,
        ["The user likes green tea.", "The user likes green tea with honey.", "The user swims."],
    )
    embedder = FakeEmbeddingProvider()
    store: VectorStore = app.state.vector_store
    for memory in memories:
        [vector] = await embedder.embed([memory.content])
        await store.upsert(memory.id, user_id, "active", embedder.model, vector)

    async with app.state.session_factory() as session:
        found = await retrieve_memories(
            session, embedder, store, user_id, "green tea", limit=5, min_similarity=0.3
        )

    assert [m.content for m in found] == [memories[0].content, memories[1].content]


@pytest.mark.parametrize("broken", ["embedder", "store"])
async def test_retrieval_failure_only_empties_memories_used(
    retrieval_settings: Settings, broken: str, caplog: pytest.LogCaptureFixture
) -> None:
    working = create_app(retrieval_settings, provider=ScriptedProvider())
    try:
        async with AsyncClient(
            transport=ASGITransport(app=working), base_url="http://127.0.0.1", headers=AUTH_HEADERS
        ) as client:
            await _send(client, await _new_conversation(client), "Remember that I like green tea")
            expected = await _send(client, await _new_conversation(client), "What drink do I like?")
        assert len(expected["memories_used"]) == 1  # type: ignore[arg-type]

        provider = ScriptedProvider()
        if broken == "embedder":
            failing = create_app(retrieval_settings, provider=provider, embedder=FailingEmbedder())
        else:
            failing = create_app(
                retrieval_settings,
                provider=provider,
                vector_store=FailingStore(),  # type: ignore[arg-type]
            )
        try:
            async with AsyncClient(
                transport=ASGITransport(app=failing),
                base_url="http://127.0.0.1",
                headers=AUTH_HEADERS,
            ) as client:
                with caplog.at_level(logging.WARNING, logger="app.memory.retrieval"):
                    actual = await _send(
                        client, await _new_conversation(client), "What drink do I like?"
                    )
        finally:
            await failing.state.engine.dispose()

        assert actual["memories_used"] == []
        for part in ("user_message", "assistant_message"):
            got, want = actual[part], expected[part]
            assert isinstance(got, dict) and isinstance(want, dict)
            assert (got["role"], got["content"], got["model_name"]) == (
                want["role"],
                want["content"],
                want["model_name"],
            )
        assert provider.requests == [
            [draft_system_message(), ChatMessage(role="user", content="What drink do I like?")]
        ]
        error_type = "EmbeddingError" if broken == "embedder" else "RuntimeError"
        assert [r.getMessage() for r in caplog.records if r.name == "app.memory.retrieval"] == [
            f"Memory retrieval failed ({error_type})"
        ]
    finally:
        async with working.state.engine.begin() as connection:
            await connection.execute(text(CLEAR_TABLES))
        await working.state.engine.dispose()


def test_retrieval_min_similarity_defaults_to_0_20(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ERECALL_RETRIEVAL_MIN_SIMILARITY", raising=False)
    settings = Settings(_env_file=None)  # type: ignore[call-arg]

    assert settings.retrieval_min_similarity == 0.20
