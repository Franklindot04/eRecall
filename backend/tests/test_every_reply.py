import uuid
from collections.abc import Sequence

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import select, update

from app.db.models import Memory
from app.embeddings import EmbeddingError, FakeEmbeddingProvider
from app.memory import (
    FakeMemoryExtractor,
    MemoryCandidate,
    Reconciliation,
    SimilarMemory,
    extract_memories_for_message,
    index_memories,
    parse_memories,
    retrieve_scored_memories,
)
from app.memory.language_model import SYSTEM_INSTRUCTION
from app.providers import ChatMessage
from tests.helpers import add_memories, local_user_id

# Fake extractor


@pytest.mark.parametrize(
    ("message", "content"),
    [
        ("I prefer short answers.", "The user prefers short answers."),
        ("Answer in Portuguese.", "The user wants answers in Portuguese."),
        ("Please reply without emojis.", "The user wants replies without emojis."),
        ("Remember that I don't like long replies.", "The user does not like long replies."),
    ],
)
async def test_fake_extractor_marks_reply_preferences(message: str, content: str) -> None:
    [candidate] = await FakeMemoryExtractor().extract(message, [])

    assert candidate.type == "preference"
    assert candidate.content == content
    assert candidate.every_reply is True


@pytest.mark.parametrize(
    "message", ["I like green tea.", "My name is Tobi.", "I want to learn to swim."]
)
async def test_fake_extractor_leaves_other_memories_unmarked(message: str) -> None:
    [candidate] = await FakeMemoryExtractor().extract(message, [])

    assert candidate.every_reply is False


async def test_fake_extractor_ignores_one_off_reply_requests() -> None:
    assert await FakeMemoryExtractor().extract("Reply to my landlord about the heater.", []) == []


# Language model extractor


def _reply(every_reply: str | None) -> str:
    extra = "" if every_reply is None else f', "every_reply": {every_reply}'
    return (
        '{"memories": [{"type": "preference", "content": "The user wants short answers.", '
        f'"confidence": 0.9{extra}}}]}}'
    )


@pytest.mark.parametrize(
    ("every_reply", "expected"),
    [
        ("true", True),
        ("false", False),
        (None, False),
        ("null", False),
        ('"true"', False),
        ("1", False),
        ("[true]", False),
    ],
)
def test_language_model_flag_is_true_only_for_json_true(
    every_reply: str | None, expected: bool
) -> None:
    [candidate] = parse_memories(_reply(every_reply))

    assert candidate.every_reply is expected
    assert candidate.content == "The user wants short answers."


def test_the_instruction_explains_the_flag_with_an_example() -> None:
    assert '"every_reply": true' in SYSTEM_INSTRUCTION
    assert "how the user wants replies" in SYSTEM_INSTRUCTION


# Retrieval


async def _stored(
    app: FastAPI, contents: Sequence[str], every_reply: Sequence[bool], status: str = "active"
) -> list[Memory]:
    """Store memories in the given order, so the last one is the newest, and index them."""
    user_id = await local_user_id(app)
    memories: list[Memory] = []
    for content, flag in zip(contents, every_reply, strict=True):
        _, [memory] = await add_memories(app, user_id, [content])
        memories.append(memory)
        async with app.state.session_factory() as session:
            await session.execute(
                update(Memory)
                .where(Memory.id == memory.id)
                .values(applies_to_every_reply=flag, status=status)
            )
            await session.commit()
    async with app.state.session_factory() as session:
        loaded = list(
            await session.scalars(select(Memory).where(Memory.id.in_([m.id for m in memories])))
        )
    await index_memories(loaded, FakeEmbeddingProvider(), app.state.vector_store)
    return memories


async def _retrieve(
    app: FastAPI, text: str, *, limit: int = 5, every_reply_limit: int = 5
) -> list[tuple[uuid.UUID, float | None]]:
    async with app.state.session_factory() as session:
        found = await retrieve_scored_memories(
            session,
            FakeEmbeddingProvider(),
            app.state.vector_store,
            await local_user_id(app),
            text,
            limit=limit,
            min_similarity=0.2,
            every_reply_limit=every_reply_limit,
        )
    return [(item.memory.id, item.similarity) for item in found]


async def test_every_reply_memories_come_first_for_any_message(app: FastAPI) -> None:
    short, tea, emoji = await _stored(
        app,
        ["The user prefers short answers.", "The user likes green tea.", "No emojis in replies."],
        [True, False, True],
    )

    unrelated = await _retrieve(app, "What is the capital of Canada?")
    related = await _retrieve(app, "Which green tea should I buy?")

    assert unrelated == [(emoji.id, None), (short.id, None)]
    assert [memory_id for memory_id, _ in related] == [emoji.id, short.id, tea.id]
    assert related[2][1] is not None


async def test_every_reply_memories_are_capped_newest_first(app: FastAPI) -> None:
    _, second, third = await _stored(
        app, ["Short answers.", "Formal tone.", "Answers in Portuguese."], [True, True, True]
    )

    assert await _retrieve(app, "Hello", every_reply_limit=2) == [
        (third.id, None),
        (second.id, None),
    ]
    assert await _retrieve(app, "Hello", every_reply_limit=0) == []
    assert len(await _retrieve(app, "Hello")) == 3


async def test_a_memory_is_never_repeated_and_the_search_still_fills_its_limit(
    app: FastAPI,
) -> None:
    short, tea, black = await _stored(
        app,
        [
            "The user likes short tea breaks.",
            "The user likes green tea.",
            "The user likes black tea.",
        ],
        [True, False, False],
    )

    found = await _retrieve(app, "tea", limit=2)

    # "short" is similar to "tea" too, but is sent once, first, as an every-reply memory.
    ids = [memory_id for memory_id, _ in found]
    assert ids[0] == short.id
    assert found[0][1] is None
    assert ids.count(short.id) == 1
    assert set(ids[1:]) == {tea.id, black.id}


async def test_archived_every_reply_memories_are_never_sent(app: FastAPI) -> None:
    await _stored(app, ["The user prefers short answers."], [True], status="archived")

    assert await _retrieve(app, "The user prefers short answers.") == []


class FailingEmbedder:
    model = "failing"

    async def embed(self, texts: Sequence[str]) -> list[list[float]]:
        raise EmbeddingError("The embedding provider could not be reached.")


async def test_every_reply_memories_are_sent_when_embedding_fails(app: FastAPI) -> None:
    [short] = await _stored(app, ["The user prefers short answers."], [True])

    async with app.state.session_factory() as session:
        found = await retrieve_scored_memories(
            session,
            FailingEmbedder(),
            app.state.vector_store,
            await local_user_id(app),
            "Hello",
            limit=5,
            min_similarity=0.2,
        )

    assert [item.memory.id for item in found] == [short.id]


# API


async def _new_conversation(client: AsyncClient) -> str:
    conversation_id: str = (await client.post("/conversations")).json()["id"]
    return conversation_id


async def test_a_reply_preference_is_used_for_an_unrelated_question(client: AsyncClient) -> None:
    first = await _new_conversation(client)
    await client.post(
        f"/conversations/{first}/messages", json={"content": "I prefer short answers."}
    )
    second = await _new_conversation(client)

    response = await client.post(
        f"/conversations/{second}/messages", json={"content": "What is the capital of Canada?"}
    )

    assert response.status_code == 201
    [used] = response.json()["memories_used"]
    assert used["content"] == "The user prefers short answers."
    assert used["applies_to_every_reply"] is True


async def test_patch_turns_the_flag_on_and_off_without_marking_an_edit(
    client: AsyncClient,
) -> None:
    conversation = await _new_conversation(client)
    await client.post(
        f"/conversations/{conversation}/messages", json={"content": "I like green tea."}
    )
    [memory] = (await client.get("/memories")).json()
    assert memory["applies_to_every_reply"] is False

    on = await client.patch(f"/memories/{memory['id']}", json={"applies_to_every_reply": True})
    listed = (await client.get("/memories")).json()
    off = await client.patch(f"/memories/{memory['id']}", json={"applies_to_every_reply": False})

    assert on.status_code == 200
    assert on.json()["applies_to_every_reply"] is True
    assert on.json()["edited"] is False
    assert on.json()["confidence"] == memory["confidence"]
    assert listed[0]["applies_to_every_reply"] is True
    assert off.json()["applies_to_every_reply"] is False


@pytest.mark.parametrize("value", [None, "yes", 2])
async def test_patch_rejects_invalid_flag_values(client: AsyncClient, value: object) -> None:
    conversation = await _new_conversation(client)
    await client.post(
        f"/conversations/{conversation}/messages", json={"content": "I like green tea."}
    )
    [memory] = (await client.get("/memories")).json()

    response = await client.patch(
        f"/memories/{memory['id']}", json={"applies_to_every_reply": value}
    )

    assert response.status_code == 422


async def test_export_includes_the_flag(client: AsyncClient) -> None:
    conversation = await _new_conversation(client)
    await client.post(
        f"/conversations/{conversation}/messages",
        json={"content": "I prefer short answers. I like green tea."},
    )

    exported = (await client.get("/memories/export")).json()["memories"]

    flags = {item["content"]: item["applies_to_every_reply"] for item in exported}
    assert flags == {
        "The user prefers short answers.": True,
        "The user likes green tea.": False,
    }


# Reconciliation


class OneCandidate:
    def __init__(self, candidate: MemoryCandidate) -> None:
        self.candidate = candidate

    async def extract(self, message: str, recent: Sequence[ChatMessage]) -> list[MemoryCandidate]:
        return [self.candidate]


class ReplaceAll:
    async def reconcile(
        self, candidate: MemoryCandidate, similar: Sequence[SimilarMemory], message: str
    ) -> Reconciliation:
        return Reconciliation("replace", tuple(memory.id for memory in similar))


@pytest.mark.parametrize("old_flag", [True, False])
async def test_a_replacing_memory_keeps_the_reply_preference_flag(
    app: FastAPI, old_flag: bool
) -> None:
    [old] = await _stored(app, ["The user wants answers in Portuguese."], [old_flag])
    candidate = MemoryCandidate("preference", "The user wants answers in Italian.", 0.8)

    [stored] = await extract_memories_for_message(
        app.state.session_factory,
        OneCandidate(candidate),
        old.source_message_id,
        FakeEmbeddingProvider(),
        app.state.vector_store,
        ReplaceAll(),
        reconcile_min_similarity=0.5,
    )

    async with app.state.session_factory() as session:
        archived = await session.get(Memory, old.id)
    assert archived is not None
    assert archived.status == "archived"
    assert stored.applies_to_every_reply is old_flag
