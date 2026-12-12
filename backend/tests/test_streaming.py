import asyncio
import json
import uuid
from collections.abc import AsyncGenerator, AsyncIterator, Sequence
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from pydantic import SecretStr
from sqlalchemy import select, text, update

from app.chat import draft_system_message
from app.config import Settings
from app.db.models import Memory, Message
from app.main import create_app
from app.memory import MemoryCandidate
from app.providers import (
    ChatMessage,
    ChatReply,
    ChatStream,
    CompatibleChatProvider,
    FakeChatProvider,
    ProviderError,
)
from app.providers.fake import fake_pieces
from tests.conftest import AUTH_HEADERS, CLEAR_TABLES
from tests.helpers import add_memories, local_user_id

MODEL = "scripted-model"
PIECES = ["Hello ", "there, ", "friend."]
FAILURE = "The language model provider could not be reached."

Event = tuple[str, dict[str, Any]]


class ScriptedProvider:
    """Streams PIECES. It can fail, or wait without end, before a given piece."""

    def __init__(self) -> None:
        self.fail_before: int | None = None
        self.hang_before: int | None = None
        self.requests: list[list[ChatMessage]] = []

    async def reply(self, messages: Sequence[ChatMessage]) -> ChatReply:
        return ChatReply(content="".join(PIECES), model=MODEL)

    def stream(self, messages: Sequence[ChatMessage]) -> ChatStream:
        self.requests.append(list(messages))
        return ChatStream(MODEL, lambda _: self._pieces())

    async def _pieces(self) -> AsyncGenerator[str]:
        for index, piece in enumerate(PIECES):
            if self.fail_before == index:
                raise ProviderError(FAILURE)
            if self.hang_before == index:
                await asyncio.Event().wait()
            yield piece


class RecordingExtractor:
    def __init__(self) -> None:
        self.messages: list[str] = []

    async def extract(self, message: str, recent: Sequence[ChatMessage]) -> list[MemoryCandidate]:
        self.messages.append(message)
        return []


@pytest.fixture
def provider() -> ScriptedProvider:
    return ScriptedProvider()


@pytest.fixture
def extractor() -> RecordingExtractor:
    return RecordingExtractor()


@pytest.fixture
async def app(
    test_settings: Settings, provider: ScriptedProvider, extractor: RecordingExtractor
) -> AsyncIterator[FastAPI]:
    application = create_app(test_settings, provider=provider, memory_extractor=extractor)
    async with application.state.engine.begin() as connection:
        await connection.execute(text(CLEAR_TABLES))
    yield application
    await _finished(application)
    async with application.state.engine.begin() as connection:
        await connection.execute(text(CLEAR_TABLES))
    await application.state.engine.dispose()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://127.0.0.1", headers=AUTH_HEADERS
    ) as c:
        yield c


async def _finished(app: FastAPI) -> None:
    """Wait until every streamed reply has been stored and its extraction has run."""
    tasks: set[asyncio.Task[None]] = app.state.reply_tasks
    if tasks:
        await asyncio.wait(set(tasks), timeout=5)


def parse_events(body: str) -> list[Event]:
    events: list[Event] = []
    for block in body.split("\n\n"):
        if not block.strip():
            continue
        name, data = "", {}
        for line in block.split("\n"):
            if line.startswith("event: "):
                name = line.removeprefix("event: ")
            elif line.startswith("data: "):
                data = json.loads(line.removeprefix("data: "))
        events.append((name, data))
    return events


async def _new_conversation(client: AsyncClient) -> str:
    conversation_id: str = (await client.post("/conversations")).json()["id"]
    return conversation_id


async def _stream(
    client: AsyncClient, path: str, body: dict[str, str] | None = None
) -> httpx.Response:
    return await client.post(path, json=body) if body is not None else await client.post(path)


async def _messages(app: FastAPI, conversation_id: str) -> list[Message]:
    async with app.state.session_factory() as session:
        found = await session.scalars(
            select(Message)
            .where(Message.conversation_id == uuid.UUID(conversation_id))
            .order_by(Message.created_at)
        )
        return list(found)


async def _disconnect_after(
    app: FastAPI, path: str, body: dict[str, str], wanted: str, count: int
) -> list[Event]:
    """Call the app as a server would, and go away once `count` events named `wanted` came."""
    gone = asyncio.Event()
    read = False
    received = ""

    async def receive() -> dict[str, Any]:
        nonlocal read
        if not read:
            read = True
            return {"type": "http.request", "body": json.dumps(body).encode(), "more_body": False}
        await gone.wait()
        return {"type": "http.disconnect"}

    async def send(message: dict[str, Any]) -> None:
        nonlocal received
        if message["type"] == "http.response.body":
            received += message.get("body", b"").decode()
            if sum(1 for name, _ in parse_events(received) if name == wanted) >= count:
                gone.set()

    scope = {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "query_string": b"",
        "root_path": "",
        "headers": [
            (b"host", b"127.0.0.1"),
            (b"content-type", b"application/json"),
            (b"authorization", AUTH_HEADERS["Authorization"].encode()),
        ],
        "client": ("127.0.0.1", 50000),
        "server": ("127.0.0.1", 80),
    }
    await asyncio.wait_for(app(scope, receive, send), timeout=5)
    await _finished(app)
    return parse_events(received)


async def test_events_come_in_order_and_the_rows_match_done(
    app: FastAPI, client: AsyncClient, provider: ScriptedProvider, extractor: RecordingExtractor
) -> None:
    conversation_id = await _new_conversation(client)
    before = (await client.get(f"/conversations/{conversation_id}")).json()["updated_at"]

    response = await _stream(
        client, f"/conversations/{conversation_id}/messages/stream", {"content": "I like tea"}
    )
    await _finished(app)

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    events = parse_events(response.text)
    assert [name for name, _ in events] == ["start", "memories", "delta", "delta", "delta", "done"]
    start, memories, *deltas, done = (data for _, data in events)
    assert start["user_message"]["role"] == "user"
    assert start["user_message"]["content"] == "I like tea"
    assert memories == {"memories": []}
    assert [d["text"] for d in deltas] == PIECES
    reply = done["assistant_message"]
    assert reply["content"] == "".join(PIECES)
    assert reply["model_name"] == MODEL
    assert reply["stopped"] is False

    user_row, reply_row = await _messages(app, conversation_id)
    assert str(user_row.id) == start["user_message"]["id"]
    assert str(reply_row.id) == reply["id"]
    assert reply_row.content == "".join(PIECES)
    assert reply_row.model_name == MODEL
    assert reply_row.stopped is False

    detail = (await client.get(f"/conversations/{conversation_id}")).json()
    assert detail["title"] == "I like tea"
    assert detail["updated_at"] > before
    assert detail["messages"][1]["stopped"] is False
    assert provider.requests[0][0] == draft_system_message()
    assert provider.requests[0][-1] == ChatMessage(role="user", content="I like tea")
    assert extractor.messages == ["I like tea"]


async def test_the_memories_event_lists_the_memories_sent(
    app: FastAPI, client: AsyncClient, provider: ScriptedProvider
) -> None:
    user_id = await local_user_id(app)
    _, [memory] = await add_memories(app, user_id, ["Prefers short answers"])
    async with app.state.session_factory() as session:
        await session.execute(
            update(Memory).where(Memory.id == memory.id).values(applies_to_every_reply=True)
        )
        await session.commit()
    conversation_id = await _new_conversation(client)

    response = await _stream(
        client, f"/conversations/{conversation_id}/messages/stream", {"content": "Hello"}
    )

    events = dict(parse_events(response.text))
    assert events["memories"]["memories"] == [
        {
            "id": str(memory.id),
            "type": "fact",
            "content": "Prefers short answers",
            "applies_to_every_reply": True,
        }
    ]
    sent = provider.requests[0]
    assert sent[1].role == "system"
    assert "Prefers short answers" in sent[1].content


async def test_a_disconnect_midway_stores_the_partial_reply_as_stopped(
    app: FastAPI, client: AsyncClient, provider: ScriptedProvider, extractor: RecordingExtractor
) -> None:
    conversation_id = await _new_conversation(client)
    provider.hang_before = 2

    events = await _disconnect_after(
        app,
        f"/conversations/{conversation_id}/messages/stream",
        {"content": "Tell me a story"},
        "delta",
        2,
    )

    assert [name for name, _ in events] == ["start", "memories", "delta", "delta"]
    user_row, reply_row = await _messages(app, conversation_id)
    assert user_row.content == "Tell me a story"
    assert reply_row.role == "assistant"
    assert reply_row.content == "Hello there, "
    assert reply_row.stopped is True
    assert extractor.messages == []
    detail = (await client.get(f"/conversations/{conversation_id}")).json()
    assert detail["messages"][1]["stopped"] is True


async def test_a_disconnect_before_the_first_piece_stores_no_reply(
    app: FastAPI, client: AsyncClient, provider: ScriptedProvider, extractor: RecordingExtractor
) -> None:
    conversation_id = await _new_conversation(client)
    provider.hang_before = 0

    await _disconnect_after(
        app,
        f"/conversations/{conversation_id}/messages/stream",
        {"content": "Hello"},
        "memories",
        1,
    )

    [user_row] = await _messages(app, conversation_id)
    assert user_row.role == "user"
    assert extractor.messages == []


async def test_a_provider_error_midway_stores_no_reply(
    app: FastAPI, client: AsyncClient, provider: ScriptedProvider, extractor: RecordingExtractor
) -> None:
    conversation_id = await _new_conversation(client)
    provider.fail_before = 2

    response = await _stream(
        client, f"/conversations/{conversation_id}/messages/stream", {"content": "Hello"}
    )
    await _finished(app)

    events = parse_events(response.text)
    assert [name for name, _ in events] == ["start", "memories", "delta", "delta", "error"]
    assert events[-1][1] == {"message": FAILURE, "user_message_kept": True}
    [user_row] = await _messages(app, conversation_id)
    assert user_row.content == "Hello"
    assert extractor.messages == []


async def test_the_reply_stream_answers_an_unanswered_message(
    app: FastAPI, client: AsyncClient, provider: ScriptedProvider, extractor: RecordingExtractor
) -> None:
    conversation_id = await _new_conversation(client)
    provider.fail_before = 0
    failed = await _stream(
        client, f"/conversations/{conversation_id}/messages/stream", {"content": "Hi there"}
    )
    await _finished(app)
    stored_id = parse_events(failed.text)[0][1]["user_message"]["id"]
    provider.fail_before = None

    response = await _stream(client, f"/conversations/{conversation_id}/reply/stream")
    await _finished(app)

    events = parse_events(response.text)
    assert [name for name, _ in events][0] == "start"
    assert [name for name, _ in events][-1] == "done"
    assert events[0][1]["user_message"]["id"] == stored_id
    rows = await _messages(app, conversation_id)
    assert [(row.role, row.content) for row in rows] == [
        ("user", "Hi there"),
        ("assistant", "".join(PIECES)),
    ]
    assert extractor.messages == ["Hi there"]


async def test_the_reply_stream_returns_409_without_an_unanswered_message(
    client: AsyncClient,
) -> None:
    conversation_id = await _new_conversation(client)

    response = await client.post(f"/conversations/{conversation_id}/reply/stream")

    assert response.status_code == 409


async def test_the_stream_endpoints_return_404_for_a_missing_conversation(
    client: AsyncClient,
) -> None:
    missing = uuid.uuid4()

    sent = await client.post(f"/conversations/{missing}/messages/stream", json={"content": "Hi"})
    asked = await client.post(f"/conversations/{missing}/reply/stream")

    assert sent.status_code == 404
    assert asked.status_code == 404


async def test_an_empty_message_is_refused_before_streaming(client: AsyncClient) -> None:
    conversation_id = await _new_conversation(client)

    response = await client.post(
        f"/conversations/{conversation_id}/messages/stream", json={"content": "   "}
    )

    assert response.status_code == 422


HISTORY = [
    ChatMessage(role="user", content="Hi"),
    ChatMessage(role="assistant", content="Hello"),
    ChatMessage(role="user", content="What is 2 + 2?\n\nAnd  3 + 3?"),
]


async def test_the_fake_provider_pieces_join_to_its_full_reply() -> None:
    provider = FakeChatProvider()
    reply = await provider.reply(HISTORY)

    pieces = [piece async for piece in provider.stream(HISTORY)]

    assert len(pieces) > 1
    assert "".join(pieces) == reply.content
    assert provider.stream(HISTORY).model == reply.model


def test_fake_pieces_keep_every_space() -> None:
    for sample in ["", "one", "  starts with spaces", "ends with spaces  ", "a\n\n```py\nx\n```"]:
        assert "".join(fake_pieces(sample)) == sample


def _sse_provider(handler: httpx.MockTransport) -> CompatibleChatProvider:
    return CompatibleChatProvider(
        base_url="http://127.0.0.1:9999/v1",
        api_key=SecretStr("test-key-not-real"),
        model="test-model",
        timeout_seconds=5,
        transport=handler,
    )


def _sse_body(*chunks: dict[str, Any]) -> bytes:
    lines = [": keep-alive", ""]
    for chunk in chunks:
        lines += [f"data: {json.dumps(chunk)}", ""]
    lines += ["data: [DONE]", ""]
    return "\n".join(lines).encode()


async def test_the_compatible_provider_reads_server_sent_lines() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            content=_sse_body(
                {"model": "test-model-2", "choices": [{"delta": {"role": "assistant"}}]},
                {"model": "test-model-2", "choices": [{"delta": {"content": "Hel"}}]},
                {"model": "test-model-2", "choices": [{"delta": {"content": "lo"}}]},
                {"model": "test-model-2", "choices": [], "usage": {"total_tokens": 3}},
            ),
        )

    stream = _sse_provider(httpx.MockTransport(handler)).stream(HISTORY)
    pieces = [piece async for piece in stream]

    assert pieces == ["Hel", "lo"]
    assert stream.model == "test-model-2"
    assert json.loads(seen[0].content)["stream"] is True
    assert seen[0].headers["Authorization"] == "Bearer test-key-not-real"


@pytest.mark.parametrize(
    ("response", "kind"),
    [
        (httpx.Response(500, content=b"broken"), "status"),
        (httpx.Response(200, content=b"data: not json\n\n"), "unreadable"),
        (httpx.Response(200, content=b"data: [DONE]\n\n"), "empty"),
    ],
)
async def test_the_compatible_provider_stream_reports_failures(
    response: httpx.Response, kind: str
) -> None:
    stream = _sse_provider(httpx.MockTransport(lambda _: response)).stream(HISTORY)

    with pytest.raises(ProviderError) as caught:
        _ = [piece async for piece in stream]

    assert caught.value.kind == kind
    assert "test-key-not-real" not in str(caught.value)
