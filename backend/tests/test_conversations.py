import uuid
from collections.abc import Sequence
from datetime import datetime

from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, text

from app.chat import DRAFT_INSTRUCTION, draft_system_message
from app.config import Settings
from app.db.models import Message
from app.providers import ChatMessage, ChatReply, ProviderError
from app.schemas import MAX_MESSAGE_LENGTH
from tests.conftest import AUTH_HEADERS, CLEAR_TABLES, build_app


def _time(value: str) -> datetime:
    return datetime.fromisoformat(value)


async def test_create_conversation_with_title(client: AsyncClient) -> None:
    response = await client.post("/conversations", json={"title": "Trip plans"})

    assert response.status_code == 201
    body = response.json()
    assert body["title"] == "Trip plans"
    assert uuid.UUID(body["id"])


async def test_create_conversation_without_body(client: AsyncClient) -> None:
    response = await client.post("/conversations")

    assert response.status_code == 201
    assert response.json()["title"] is None


async def test_list_conversations_newest_first(client: AsyncClient) -> None:
    first = (await client.post("/conversations", json={"title": "First"})).json()
    second = (await client.post("/conversations", json={"title": "Second"})).json()

    response = await client.get("/conversations")

    assert response.status_code == 200
    assert [c["id"] for c in response.json()] == [second["id"], first["id"]]


async def test_sending_a_message_moves_the_conversation_first(client: AsyncClient) -> None:
    first = (await client.post("/conversations", json={"title": "First"})).json()
    second = (await client.post("/conversations", json={"title": "Second"})).json()

    await client.post(f"/conversations/{first['id']}/messages", json={"content": "hello"})

    listed = (await client.get("/conversations")).json()
    assert [c["id"] for c in listed] == [first["id"], second["id"]]
    assert _time(listed[0]["updated_at"]) > _time(first["updated_at"])
    assert listed[0]["created_at"] == first["created_at"]


async def test_get_conversation_returns_messages(client: AsyncClient) -> None:
    conversation = (await client.post("/conversations")).json()

    response = await client.get(f"/conversations/{conversation['id']}")

    assert response.status_code == 200
    assert response.json()["id"] == conversation["id"]
    assert response.json()["messages"] == []


async def test_get_missing_conversation_returns_404(client: AsyncClient) -> None:
    response = await client.get(f"/conversations/{uuid.uuid4()}")

    assert response.status_code == 404
    assert response.json() == {"detail": "Conversation not found."}


async def test_send_message_stores_both_messages(client: AsyncClient) -> None:
    conversation = (await client.post("/conversations")).json()
    url = f"/conversations/{conversation['id']}/messages"

    response = await client.post(url, json={"content": "  I like green tea  "})

    assert response.status_code == 201
    body = response.json()
    assert body["user_message"]["role"] == "user"
    assert body["user_message"]["content"] == "I like green tea"
    assert body["user_message"]["model_name"] is None
    assert body["assistant_message"]["role"] == "assistant"
    assert body["assistant_message"]["content"] == "You said: I like green tea"
    assert body["assistant_message"]["model_name"] == "fake-echo"

    stored = (await client.get(f"/conversations/{conversation['id']}")).json()
    assert [(m["role"], m["content"]) for m in stored["messages"]] == [
        ("user", "I like green tea"),
        ("assistant", "You said: I like green tea"),
    ]
    assert stored["title"] == "I like green tea"


async def test_send_message_keeps_history_in_order(client: AsyncClient) -> None:
    conversation = (await client.post("/conversations", json={"title": "Chat"})).json()
    url = f"/conversations/{conversation['id']}/messages"

    await client.post(url, json={"content": "one"})
    await client.post(url, json={"content": "two"})

    stored = (await client.get(f"/conversations/{conversation['id']}")).json()
    assert [m["content"] for m in stored["messages"]] == [
        "one",
        "You said: one",
        "two",
        "You said: two",
    ]
    assert stored["title"] == "Chat"


async def test_send_message_rejects_empty_and_too_long(client: AsyncClient) -> None:
    conversation = (await client.post("/conversations")).json()
    url = f"/conversations/{conversation['id']}/messages"

    assert (await client.post(url, json={"content": "   "})).status_code == 422
    too_long = "a" * (MAX_MESSAGE_LENGTH + 1)
    assert (await client.post(url, json={"content": too_long})).status_code == 422


async def test_send_message_to_missing_conversation_returns_404(client: AsyncClient) -> None:
    response = await client.post(f"/conversations/{uuid.uuid4()}/messages", json={"content": "hi"})

    assert response.status_code == 404


class FailingProvider:
    def __init__(self) -> None:
        self.received: list[ChatMessage] = []

    async def reply(self, messages: Sequence[ChatMessage]) -> ChatReply:
        self.received = list(messages)
        raise ProviderError("The language model provider could not be reached.")


async def test_provider_failure_returns_502_and_keeps_user_message(
    test_settings: Settings,
) -> None:
    provider = FailingProvider()
    application = build_app(test_settings, provider=provider)
    try:
        async with AsyncClient(
            transport=ASGITransport(app=application),
            base_url="http://127.0.0.1",
            headers=AUTH_HEADERS,
        ) as client:
            conversation = (await client.post("/conversations")).json()

            response = await client.post(
                f"/conversations/{conversation['id']}/messages", json={"content": "hello"}
            )

            assert response.status_code == 502
            assert response.json() == {
                "detail": "The language model provider could not be reached."
            }
            assert provider.received == [
                draft_system_message(),
                ChatMessage(role="user", content="hello"),
            ]

            stored = (await client.get(f"/conversations/{conversation['id']}")).json()
            assert [(m["role"], m["content"]) for m in stored["messages"]] == [("user", "hello")]
    finally:
        await application.state.engine.dispose()


async def test_failed_reply_still_moves_the_conversation_first(test_settings: Settings) -> None:
    application = build_app(test_settings, provider=FailingProvider())
    try:
        async with AsyncClient(
            transport=ASGITransport(app=application),
            base_url="http://127.0.0.1",
            headers=AUTH_HEADERS,
        ) as client:
            first = (await client.post("/conversations", json={"title": "First"})).json()
            second = (await client.post("/conversations", json={"title": "Second"})).json()

            response = await client.post(
                f"/conversations/{first['id']}/messages", json={"content": "hello"}
            )

            assert response.status_code == 502
            listed = (await client.get("/conversations")).json()
            ids = [c["id"] for c in listed]
            assert ids.index(first["id"]) < ids.index(second["id"])
            moved = next(c for c in listed if c["id"] == first["id"])
            assert _time(moved["updated_at"]) > _time(first["updated_at"])
    finally:
        await application.state.engine.dispose()


async def test_cors_allows_post_with_content_type(client: AsyncClient) -> None:
    response = await client.options(
        "/conversations",
        headers={
            "Origin": "http://127.0.0.1:3000",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type",
        },
    )

    assert response.status_code == 200
    assert "POST" in response.headers["access-control-allow-methods"]
    assert "content-type" in response.headers["access-control-allow-headers"].lower()


class RecordingProvider:
    """Replies with fixed text and records every request it was sent."""

    def __init__(self) -> None:
        self.requests: list[list[ChatMessage]] = []

    async def reply(self, messages: Sequence[ChatMessage]) -> ChatReply:
        self.requests.append(list(messages))
        return ChatReply(content="Done.", model="recording")


async def test_draft_instruction_is_sent_first_and_never_stored(test_settings: Settings) -> None:
    provider = RecordingProvider()
    application = build_app(test_settings, provider=provider)
    try:
        async with AsyncClient(
            transport=ASGITransport(app=application),
            base_url="http://127.0.0.1",
            headers=AUTH_HEADERS,
        ) as client:
            conversation = (await client.post("/conversations")).json()
            url = f"/conversations/{conversation['id']}/messages"

            assert (await client.post(url, json={"content": "Write me a short poem"})).is_success
            assert (await client.post(url, json={"content": "No copy box"})).is_success

            stored = (await client.get(f"/conversations/{conversation['id']}")).json()

        assert provider.requests[0] == [
            ChatMessage(role="system", content=DRAFT_INSTRUCTION),
            ChatMessage(role="user", content="Write me a short poem"),
        ]
        assert provider.requests[1][0] == draft_system_message()
        assert [m.role for m in provider.requests[1]] == ["system", "user", "assistant", "user"]
        assert [(m["role"], m["content"]) for m in stored["messages"]] == [
            ("user", "Write me a short poem"),
            ("assistant", "Done."),
            ("user", "No copy box"),
            ("assistant", "Done."),
        ]
        async with application.state.session_factory() as session:
            count = await session.scalar(
                select(func.count())
                .select_from(Message)
                .where(Message.content == DRAFT_INSTRUCTION)
            )
        assert count == 0
    finally:
        async with application.state.engine.begin() as connection:
            await connection.execute(text(CLEAR_TABLES))
        await application.state.engine.dispose()


def test_draft_instruction_covers_requests_for_no_copy_button() -> None:
    assert "no copy button" in DRAFT_INSTRUCTION
    assert "without a draft block" in DRAFT_INSTRUCTION
