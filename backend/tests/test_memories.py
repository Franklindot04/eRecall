import logging
import uuid
from collections.abc import AsyncIterator, Sequence

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from pydantic import SecretStr
from sqlalchemy import func, select, text

from app.config import Settings
from app.db.models import Memory
from app.memory import (
    FakeMemoryExtractor,
    LanguageModelMemoryExtractor,
    MemoryCandidate,
    build_memory_extractor,
)
from app.providers import ChatMessage, FakeChatProvider
from tests.conftest import AUTH_HEADERS, CLEAR_TABLES, build_app
from tests.test_conversations import FailingProvider


async def _send(client: AsyncClient, conversation_id: str, content: str) -> dict[str, object]:
    response = await client.post(
        f"/conversations/{conversation_id}/messages", json={"content": content}
    )
    assert response.status_code == 201
    body: dict[str, object] = response.json()
    return body


async def _count_memories(app: FastAPI) -> int:
    async with app.state.session_factory() as session:
        count: int = await session.scalar(select(func.count()).select_from(Memory))
        return count


async def test_sending_a_message_stores_linked_memories(client: AsyncClient) -> None:
    conversation = (await client.post("/conversations")).json()

    exchange = await _send(client, conversation["id"], "Remember that I like green tea")

    user_message = exchange["user_message"]
    assert isinstance(user_message, dict)
    response = await client.get("/memories")
    assert response.status_code == 200
    memories = response.json()
    assert len(memories) == 1
    memory = memories[0]
    assert memory["type"] == "preference"
    assert memory["content"] == "The user likes green tea."
    assert memory["confidence"] == 0.9
    assert memory["status"] == "active"
    assert memory["source_message_id"] == user_message["id"]
    assert memory["conversation_id"] == conversation["id"]
    assert uuid.UUID(memory["id"])


async def test_copy_button_preference_is_stored_as_a_normal_memory(client: AsyncClient) -> None:
    conversation = (await client.post("/conversations")).json()

    await _send(client, conversation["id"], "I prefer drafts without copy buttons.")

    memories = (await client.get("/memories")).json()
    assert [(m["type"], m["content"]) for m in memories] == [
        ("preference", "The user prefers drafts without copy buttons.")
    ]


async def test_message_with_nothing_to_keep_stores_no_memories(
    app: FastAPI, client: AsyncClient
) -> None:
    conversation = (await client.post("/conversations")).json()

    await _send(client, conversation["id"], "What time is it?")

    assert (await client.get("/memories")).json() == []
    assert await _count_memories(app) == 0


async def test_memories_are_listed_newest_first(client: AsyncClient) -> None:
    conversation = (await client.post("/conversations")).json()

    await _send(client, conversation["id"], "My name is Tobi.")
    await _send(client, conversation["id"], "I want to learn to swim.")

    contents = [m["content"] for m in (await client.get("/memories")).json()]
    assert contents == ["The user wants to learn to swim.", "The user's name is Tobi."]


async def test_duplicate_content_is_not_stored_twice(app: FastAPI, client: AsyncClient) -> None:
    first = (await client.post("/conversations")).json()
    second = (await client.post("/conversations")).json()

    await _send(client, first["id"], "I like green tea. I like green tea.")
    await _send(client, first["id"], "i like GREEN TEA")
    await _send(client, second["id"], "Remember that I like green tea")

    memories = (await client.get("/memories")).json()
    assert [m["content"] for m in memories] == ["The user likes green tea."]
    assert await _count_memories(app) == 1


async def test_archived_memory_does_not_block_new_one(app: FastAPI, client: AsyncClient) -> None:
    conversation = (await client.post("/conversations")).json()
    await _send(client, conversation["id"], "I like green tea")
    async with app.state.engine.begin() as connection:
        await connection.execute(text("UPDATE memories SET status = 'archived'"))

    await _send(client, conversation["id"], "I like green tea")

    memories = (await client.get("/memories")).json()
    assert len(memories) == 1
    assert await _count_memories(app) == 2


async def test_memories_filter_by_conversation(client: AsyncClient) -> None:
    first = (await client.post("/conversations")).json()
    second = (await client.post("/conversations")).json()
    await _send(client, first["id"], "I like green tea")
    await _send(client, second["id"], "I am learning French")

    only_first = (await client.get("/memories", params={"conversation_id": first["id"]})).json()
    only_second = (await client.get("/memories", params={"conversation_id": second["id"]})).json()
    unknown = (await client.get("/memories", params={"conversation_id": str(uuid.uuid4())})).json()

    assert [m["content"] for m in only_first] == ["The user likes green tea."]
    assert [m["conversation_id"] for m in only_first] == [first["id"]]
    assert [m["content"] for m in only_second] == ["The user is learning French."]
    assert unknown == []
    assert (await client.get("/memories", params={"conversation_id": "nope"})).status_code == 422


async def test_deleting_a_conversation_removes_its_memories(
    app: FastAPI, client: AsyncClient
) -> None:
    kept = (await client.post("/conversations")).json()
    removed = (await client.post("/conversations")).json()
    await _send(client, kept["id"], "I like green tea")
    await _send(client, removed["id"], "I like black coffee")
    assert await _count_memories(app) == 2

    async with app.state.engine.begin() as connection:
        await connection.execute(
            text("DELETE FROM conversations WHERE id = :id"), {"id": removed["id"]}
        )

    assert await _count_memories(app) == 1
    assert [m["content"] for m in (await client.get("/memories")).json()] == [
        "The user likes green tea."
    ]


class FailingExtractor:
    def __init__(self) -> None:
        self.calls = 0

    async def extract(self, message: str, recent: Sequence[ChatMessage]) -> list[MemoryCandidate]:
        self.calls += 1
        raise RuntimeError(f"broken while reading {message}")


@pytest.fixture
async def failing_app(test_settings: Settings) -> AsyncIterator[tuple[FastAPI, FailingExtractor]]:
    extractor = FailingExtractor()
    application = build_app(test_settings)
    application.state.memory_extractor = extractor
    yield application, extractor
    await application.state.engine.dispose()


async def test_failing_extractor_does_not_change_the_chat_response(
    failing_app: tuple[FastAPI, FailingExtractor],
    client: AsyncClient,
    caplog: pytest.LogCaptureFixture,
) -> None:
    application, extractor = failing_app
    secret_text = "I like a very private thing"
    async with AsyncClient(
        transport=ASGITransport(app=application), base_url="http://127.0.0.1", headers=AUTH_HEADERS
    ) as failing_client:
        conversation = (await failing_client.post("/conversations")).json()
        with caplog.at_level(logging.WARNING, logger="app.memory.service"):
            response = await failing_client.post(
                f"/conversations/{conversation['id']}/messages", json={"content": secret_text}
            )

    assert response.status_code == 201
    body = response.json()
    assert body["user_message"]["content"] == secret_text
    assert body["assistant_message"]["content"] == f"You said: {secret_text}"
    assert extractor.calls == 1
    assert (await client.get("/memories")).json() == []

    messages = [
        record.getMessage() for record in caplog.records if record.name == "app.memory.service"
    ]
    assert messages == [
        f"Memory extraction failed for message {body['user_message']['id']} (RuntimeError)"
    ]
    assert all(secret_text not in record.getMessage() for record in caplog.records)


async def test_extraction_is_not_scheduled_when_provider_fails(
    test_settings: Settings,
) -> None:
    extractor = FailingExtractor()
    application = build_app(test_settings, provider=FailingProvider())
    application.state.memory_extractor = extractor
    try:
        async with AsyncClient(
            transport=ASGITransport(app=application),
            base_url="http://127.0.0.1",
            headers=AUTH_HEADERS,
        ) as client:
            conversation = (await client.post("/conversations")).json()
            response = await client.post(
                f"/conversations/{conversation['id']}/messages", json={"content": "I like tea"}
            )
        assert response.status_code == 502
        assert extractor.calls == 0
    finally:
        await application.state.engine.dispose()


async def test_extraction_can_be_turned_off(test_settings: Settings) -> None:
    settings = test_settings.model_copy(update={"memory_extraction_enabled": False})
    application = build_app(settings)
    try:
        assert application.state.memory_extractor is None
        async with AsyncClient(
            transport=ASGITransport(app=application),
            base_url="http://127.0.0.1",
            headers=AUTH_HEADERS,
        ) as client:
            conversation = (await client.post("/conversations")).json()
            await _send(client, conversation["id"], "I like green tea")
            assert (await client.get("/memories")).json() == []
    finally:
        async with application.state.engine.begin() as connection:
            await connection.execute(text(CLEAR_TABLES))
        await application.state.engine.dispose()


def test_extractor_follows_the_provider_setting() -> None:
    fake = Settings(_env_file=None, llm_provider="fake")  # type: ignore[call-arg]
    compatible = Settings(
        _env_file=None,  # type: ignore[call-arg]
        llm_provider="compatible",
        llm_base_url="http://127.0.0.1:9999/v1",
        llm_api_key=SecretStr("test-key-not-real"),
        llm_model="test-model",
    )
    off = Settings(_env_file=None, memory_extraction_enabled=False)  # type: ignore[call-arg]

    assert isinstance(build_memory_extractor(fake, FakeChatProvider()), FakeMemoryExtractor)
    assert isinstance(
        build_memory_extractor(compatible, FakeChatProvider()), LanguageModelMemoryExtractor
    )
    assert build_memory_extractor(off, FakeChatProvider()) is None
