import json
import logging
import uuid
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from pydantic import SecretStr
from sqlalchemy import text

from app.config import Settings
from app.embeddings import FakeEmbeddingProvider
from app.main import create_app
from app.memory import (
    FakeMemoryReconciler,
    LanguageModelMemoryReconciler,
    MemoryCandidate,
    Reconciliation,
    SimilarMemory,
    build_memory_reconciler,
    retrieve_memories,
)
from app.memory.reconcile import MAX_SOURCE_MESSAGE_LENGTH
from app.providers import ChatMessage, ChatReply, FakeChatProvider, ProviderError
from app.vectors import VectorStore
from app.vectors.pgvector import MemoryEmbedding
from tests.conftest import AUTH_HEADERS, CLEAR_TABLES
from tests.helpers import local_user_id

CANDIDATE = MemoryCandidate("preference", "The user likes black tea.", 0.8)
MESSAGE = "I like black tea."


def _similar(*pairs: tuple[str, float], kind: str = "preference") -> list[SimilarMemory]:
    return [
        SimilarMemory(id=uuid.uuid4(), type=kind, content=content, similarity=similarity)  # type: ignore[arg-type]
        for content, similarity in pairs
    ]


class ScriptedProvider:
    """Replies with a fixed text, or raises, and records every request."""

    def __init__(self, content: str = "", error: Exception | None = None) -> None:
        self.content = content
        self.error = error
        self.requests: list[list[ChatMessage]] = []

    async def reply(self, messages: Sequence[ChatMessage]) -> ChatReply:
        self.requests.append(list(messages))
        if self.error is not None:
            raise self.error
        return ChatReply(content=self.content, model="scripted")


async def test_fake_reconciler_skips_a_close_memory_of_the_same_type() -> None:
    reconciler = FakeMemoryReconciler()

    same = await reconciler.reconcile(
        CANDIDATE, _similar(("The user likes black tea!", 0.9)), MESSAGE
    )
    other_type = await reconciler.reconcile(
        CANDIDATE, _similar(("The user likes black tea!", 0.95), kind="fact"), MESSAGE
    )
    below = await reconciler.reconcile(CANDIDATE, _similar(("The user likes tea.", 0.89)), MESSAGE)
    nothing = await reconciler.reconcile(CANDIDATE, [], MESSAGE)

    assert same == Reconciliation("skip")
    assert other_type == Reconciliation("keep")
    assert below == Reconciliation("keep")
    assert nothing == Reconciliation("keep")


async def test_language_model_reconciler_keep_and_skip() -> None:
    similar = _similar(("The user likes green tea.", 0.7))

    keep = await LanguageModelMemoryReconciler(
        ScriptedProvider('{"decision": "keep", "replace": []}')
    ).reconcile(CANDIDATE, similar, MESSAGE)
    skip = await LanguageModelMemoryReconciler(
        ScriptedProvider('```json\n{"decision": "skip"}\n```')
    ).reconcile(CANDIDATE, similar, MESSAGE)

    assert keep == Reconciliation("keep")
    assert skip == Reconciliation("skip")


async def test_language_model_reconciler_replace_uses_numbers_from_one() -> None:
    similar = _similar(("The user likes green tea.", 0.8), ("The user drinks coffee.", 0.6))
    provider = ScriptedProvider('{"decision": "replace", "replace": [2, 1, 2]}')

    result = await LanguageModelMemoryReconciler(provider).reconcile(CANDIDATE, similar, MESSAGE)

    assert result == Reconciliation("replace", (similar[1].id, similar[0].id))
    [request] = provider.requests
    assert [m.role for m in request] == ["system", "user"]
    assert request[1].content == (
        "User message:\nI like black tea.\n\n"
        "New memory:\n(preference) The user likes black tea.\n\n"
        "Existing memories:\n"
        "1. (preference) The user likes green tea.\n"
        "2. (preference) The user drinks coffee."
    )


@pytest.mark.parametrize(
    "reply",
    [
        "not json",
        "[]",
        '{"decision": "merge"}',
        '{"decision": "replace"}',
        '{"decision": "replace", "replace": []}',
        '{"decision": "replace", "replace": [0]}',
        '{"decision": "replace", "replace": [3]}',
        '{"decision": "replace", "replace": [-1]}',
        '{"decision": "replace", "replace": ["1"]}',
        '{"decision": "replace", "replace": [true]}',
        '{"decision": "replace", "replace": [1.0]}',
    ],
)
async def test_language_model_reconciler_keeps_on_an_invalid_reply(
    reply: str, caplog: pytest.LogCaptureFixture
) -> None:
    similar = _similar(("The user likes green tea.", 0.8), ("The user drinks coffee.", 0.6))

    with caplog.at_level(logging.WARNING, logger="app.memory.reconcile"):
        result = await LanguageModelMemoryReconciler(ScriptedProvider(reply)).reconcile(
            CANDIDATE, similar, MESSAGE
        )

    assert result == Reconciliation("keep")
    assert [r.getMessage() for r in caplog.records] == [
        "Memory reconciliation reply could not be read"
    ]


async def test_language_model_reconciler_keeps_when_the_provider_fails(
    caplog: pytest.LogCaptureFixture,
) -> None:
    provider = ScriptedProvider(error=ProviderError("The provider could not be reached."))

    with caplog.at_level(logging.WARNING, logger="app.memory.reconcile"):
        result = await LanguageModelMemoryReconciler(provider).reconcile(
            CANDIDATE, _similar(("The user likes green tea.", 0.8)), MESSAGE
        )

    assert result == Reconciliation("keep")
    assert [r.getMessage() for r in caplog.records] == [
        "Memory reconciliation request failed (ProviderError)"
    ]


async def test_language_model_reconciler_does_not_ask_without_similar_memories() -> None:
    provider = ScriptedProvider('{"decision": "skip"}')

    result = await LanguageModelMemoryReconciler(provider).reconcile(CANDIDATE, [], MESSAGE)

    assert result == Reconciliation("keep")
    assert provider.requests == []


def test_reconciler_follows_the_provider_setting() -> None:
    fake = Settings(_env_file=None, llm_provider="fake")  # type: ignore[call-arg]
    compatible = Settings(
        _env_file=None,  # type: ignore[call-arg]
        llm_provider="compatible",
        llm_base_url="http://127.0.0.1:9999/v1",
        llm_api_key=SecretStr("test-key-not-real"),
        llm_model="test-model",
    )

    assert isinstance(build_memory_reconciler(fake, FakeChatProvider()), FakeMemoryReconciler)
    assert isinstance(
        build_memory_reconciler(compatible, FakeChatProvider()), LanguageModelMemoryReconciler
    )


def test_upkeep_settings_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ERECALL_MEMORY_RECONCILE_MIN_SIMILARITY", raising=False)
    monkeypatch.delenv("ERECALL_EVENT_MEMORY_DAYS", raising=False)
    settings = Settings(_env_file=None)  # type: ignore[call-arg]

    assert settings.memory_reconcile_min_similarity == 0.6
    assert settings.event_memory_days == 90


class CountingReconciler:
    """Records what it was asked and answers with a fixed decision, or raises."""

    def __init__(self, answer: str = "keep", error: Exception | None = None) -> None:
        self.answer = answer
        self.error = error
        self.calls: list[tuple[MemoryCandidate, list[SimilarMemory], str]] = []

    async def reconcile(
        self, candidate: MemoryCandidate, similar: Sequence[SimilarMemory], message: str
    ) -> Reconciliation:
        self.calls.append((candidate, list(similar), message))
        if self.error is not None:
            raise self.error
        if self.answer == "replace":
            return Reconciliation("replace", (similar[0].id,))
        return Reconciliation(self.answer)  # type: ignore[arg-type]


@asynccontextmanager
async def _app_with(
    test_settings: Settings, reconciler: object
) -> AsyncIterator[tuple[FastAPI, AsyncClient]]:
    application = create_app(test_settings, memory_reconciler=reconciler)  # type: ignore[arg-type]
    async with application.state.engine.begin() as connection:
        await connection.execute(text(CLEAR_TABLES))
    try:
        async with AsyncClient(
            transport=ASGITransport(app=application),
            base_url="http://127.0.0.1",
            headers=AUTH_HEADERS,
        ) as client:
            yield application, client
    finally:
        async with application.state.engine.begin() as connection:
            await connection.execute(text(CLEAR_TABLES))
        await application.state.engine.dispose()


async def _say(client: AsyncClient, content: str) -> None:
    conversation_id = (await client.post("/conversations")).json()["id"]
    response = await client.post(
        f"/conversations/{conversation_id}/messages", json={"content": content}
    )
    assert response.status_code == 201


async def _contents(client: AsyncClient, status: str = "active") -> list[str]:
    memories = (await client.get("/memories", params={"status": status})).json()
    return [m["content"] for m in memories]


async def test_a_near_duplicate_is_skipped(client: AsyncClient) -> None:
    await _say(client, "I like green tea")
    await _say(client, "I like the green tea")

    assert await _contents(client, "all") == ["The user likes green tea."]


async def test_a_near_duplicate_in_one_message_is_skipped(client: AsyncClient) -> None:
    await _say(client, "I like green tea. I like the green tea.")

    assert await _contents(client, "all") == ["The user likes green tea."]


async def test_an_unrelated_memory_is_kept(test_settings: Settings) -> None:
    reconciler = CountingReconciler("skip")
    async with _app_with(test_settings, reconciler) as (application, client):
        await _say(client, "I like green tea")
        await _say(client, "I want to learn to swim")

        assert await _contents(client) == [
            "The user wants to learn to swim.",
            "The user likes green tea.",
        ]
        assert reconciler.calls == []


async def test_a_replacing_memory_archives_the_old_one(test_settings: Settings) -> None:
    provider = ScriptedProvider('{"decision": "replace", "replace": [1]}')
    reconciler = LanguageModelMemoryReconciler(provider)
    async with _app_with(test_settings, reconciler) as (application, client):
        await _say(client, "I like green tea")
        [old] = (await client.get("/memories")).json()
        await _say(client, "I like black tea")

        assert await _contents(client) == ["The user likes black tea."]
        assert await _contents(client, "archived") == ["The user likes green tea."]
        assert len(provider.requests) == 1
        assert "1. (preference) The user likes green tea." in provider.requests[0][1].content

        async with application.state.session_factory() as session:
            row = await session.get(MemoryEmbedding, uuid.UUID(old["id"]))
            assert row is not None and row.status == "archived"
            store: VectorStore = application.state.vector_store
            found = await retrieve_memories(
                session,
                FakeEmbeddingProvider(),
                store,
                await local_user_id(application),
                "green tea",
                limit=5,
                min_similarity=0.1,
            )
        assert [m.content for m in found] == ["The user likes black tea."]


async def test_a_failing_reconciler_keeps_the_memory(
    test_settings: Settings, caplog: pytest.LogCaptureFixture
) -> None:
    reconciler = CountingReconciler(error=RuntimeError("broken while reading black tea"))
    async with _app_with(test_settings, reconciler) as (application, client):
        await _say(client, "I like green tea")
        with caplog.at_level(logging.WARNING, logger="app.memory.service"):
            await _say(client, "I like black tea")

        assert await _contents(client) == [
            "The user likes black tea.",
            "The user likes green tea.",
        ]
        assert len(reconciler.calls) == 1
        messages = [r.getMessage() for r in caplog.records if r.name == "app.memory.service"]
        assert len(messages) == 1
        assert messages[0].startswith("Memory reconciliation failed for message ")
        assert messages[0].endswith(" (RuntimeError)")
        assert all("tea" not in m for m in messages)


async def test_reconciliation_uses_the_similarity_setting(test_settings: Settings) -> None:
    reconciler = CountingReconciler("keep")
    strict = test_settings.model_copy(update={"memory_reconcile_min_similarity": 0.99})
    async with _app_with(strict, reconciler) as (application, client):
        await _say(client, "I like green tea")
        await _say(client, "I like black tea")

        assert reconciler.calls == []
        assert len(await _contents(client)) == 2


async def test_fake_reconciler_replaces_when_the_message_says_something_ended() -> None:
    reconciler = FakeMemoryReconciler()
    stopped = MemoryCandidate("fact", "The user has stopped learning Rust.", 0.8)
    similar = _similar(
        ("The user is learning Rust.", 0.82), ("The user likes Rust books.", 0.59), kind="goal"
    )

    results = [
        await reconciler.reconcile(stopped, similar, message)
        for message in (
            "I've stopped learning Rust.",
            "I no longer learn Rust.",
            "I quit Rust last week.",
            "I don't write Rust anymore.",
            "I do not use Rust anymore!",
        )
    ]
    plain = await reconciler.reconcile(stopped, similar, "I am learning Rust slowly.")
    far = await reconciler.reconcile(
        stopped, _similar(("The user likes Rust books.", 0.59)), "I stopped learning Rust."
    )

    assert results == [Reconciliation("replace", (similar[0].id,))] * 5
    assert plain == Reconciliation("keep")
    assert far == Reconciliation("keep")


async def test_fake_reconciler_still_skips_a_near_duplicate_on_an_ending_message() -> None:
    similar = _similar(("The user likes black tea.", 0.95))

    result = await FakeMemoryReconciler().reconcile(
        CANDIDATE, similar, "I stopped and I like black tea."
    )

    assert result == Reconciliation("skip")


async def test_language_model_reconciler_prompt_holds_the_source_message() -> None:
    provider = ScriptedProvider('{"decision": "keep"}')
    long_message = "I moved to Berlin. " + "x" * 2000

    await LanguageModelMemoryReconciler(provider).reconcile(
        CANDIDATE, _similar(("The user likes green tea.", 0.8)), "I gave up green tea for black."
    )
    await LanguageModelMemoryReconciler(provider).reconcile(
        CANDIDATE, _similar(("The user likes green tea.", 0.8)), long_message
    )

    system, first = provider.requests[0]
    assert first.content.startswith("User message:\nI gave up green tea for black.\n\nNew memory:")
    assert "no longer true" in system.content
    assert "stopped, no longer, moved, changed or finished" in system.content
    assert "even if the new memory alone would not" in system.content
    second = provider.requests[1][1].content
    sent = second.split("\n\nNew memory:")[0].removeprefix("User message:\n")
    assert sent.startswith("I moved to Berlin.")
    assert sent.endswith("...")
    assert len(sent) == MAX_SOURCE_MESSAGE_LENGTH + 3


async def test_extraction_passes_the_message_to_the_reconciler(test_settings: Settings) -> None:
    reconciler = CountingReconciler("keep")
    async with _app_with(test_settings, reconciler) as (application, client):
        await _say(client, "I like green tea")
        await _say(client, "I like black tea")

        assert [message for _, _, message in reconciler.calls] == ["I like black tea"]


async def test_a_replace_chosen_from_the_message_archives_the_old_memory(
    test_settings: Settings,
) -> None:
    class MessageProvider(ScriptedProvider):
        """Replaces the existing memory about Paris only when the user message says they moved."""

        async def reply(self, messages: Sequence[ChatMessage]) -> ChatReply:
            self.requests.append(list(messages))
            user_message, rest = messages[1].content.split("\n\nNew memory:")
            existing = rest.split("Existing memories:\n")[1].splitlines()
            paris = [n for n, line in enumerate(existing, start=1) if "Paris" in line]
            if "I moved" in user_message and paris:
                return ChatReply(
                    content=json.dumps({"decision": "replace", "replace": paris}), model="scripted"
                )
            return ChatReply(content='{"decision": "keep"}', model="scripted")

    provider = MessageProvider()
    async with _app_with(test_settings, LanguageModelMemoryReconciler(provider)) as (
        application,
        client,
    ):
        await _say(client, "I want to live in Paris")
        await _say(client, "I want to live by the sea")
        assert len(await _contents(client)) == 2

        await _say(client, "I moved. I want to live in Lisbon")

        assert await _contents(client) == [
            "The user wants to live in Lisbon.",
            "The user wants to live by the sea.",
        ]
        assert await _contents(client, "archived") == ["The user wants to live in Paris."]
        assert provider.requests[-1][1].content.startswith(
            "User message:\nI moved. I want to live in Lisbon\n\n"
        )


async def test_stopping_one_thing_and_starting_another(client: AsyncClient) -> None:
    await _say(client, "I am learning Rust")

    await _say(client, "I've stopped learning Rust. I'm learning Go now.")

    assert await _contents(client) == [
        "The user is learning Go now.",
        "The user has stopped learning Rust.",
    ]
    assert await _contents(client, "archived") == ["The user is learning Rust."]
