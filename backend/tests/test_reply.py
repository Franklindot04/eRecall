import uuid
from collections.abc import AsyncIterator, Sequence
from datetime import datetime

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from app.chat import draft_system_message
from app.config import Settings
from app.providers import ChatMessage, ChatReply, FakeChatProvider, ProviderError
from tests.conftest import AUTH_HEADERS, CLEAR_TABLES, build_app


class SwitchableProvider:
    """Fails while `failing` is true, and replies like the fake provider otherwise."""

    def __init__(self) -> None:
        self.failing = False
        self.requests: list[list[ChatMessage]] = []
        self._fake = FakeChatProvider()

    async def reply(self, messages: Sequence[ChatMessage]) -> ChatReply:
        self.requests.append(list(messages))
        if self.failing:
            raise ProviderError("The language model provider could not be reached.")
        return await self._fake.reply(messages)


@pytest.fixture
def provider() -> SwitchableProvider:
    return SwitchableProvider()


@pytest.fixture
async def client(
    test_settings: Settings, provider: SwitchableProvider
) -> AsyncIterator[AsyncClient]:
    application = build_app(test_settings, provider=provider)
    async with application.state.engine.begin() as connection:
        await connection.execute(text(CLEAR_TABLES))
    try:
        async with AsyncClient(
            transport=ASGITransport(app=application),
            base_url="http://127.0.0.1",
            headers=AUTH_HEADERS,
        ) as c:
            yield c
    finally:
        async with application.state.engine.begin() as connection:
            await connection.execute(text(CLEAR_TABLES))
        await application.state.engine.dispose()


async def _new_conversation(client: AsyncClient) -> str:
    conversation_id: str = (await client.post("/conversations")).json()["id"]
    return conversation_id


async def _failed_send(client: AsyncClient, provider: SwitchableProvider, content: str) -> str:
    """Sends a message whose reply fails, so the conversation ends with a stored user message."""
    conversation_id = await _new_conversation(client)
    provider.failing = True
    response = await client.post(
        f"/conversations/{conversation_id}/messages", json={"content": content}
    )
    assert response.status_code == 502
    provider.failing = False
    return conversation_id


async def _stored(client: AsyncClient, conversation_id: str) -> dict[str, object]:
    body: dict[str, object] = (await client.get(f"/conversations/{conversation_id}")).json()
    return body


async def test_a_reply_after_a_failed_send_stores_one_message_and_one_reply(
    client: AsyncClient, provider: SwitchableProvider
) -> None:
    conversation_id = await _failed_send(client, provider, "I like green tea")
    [stored_user] = (await _stored(client, conversation_id))["messages"]  # type: ignore[misc]

    response = await client.post(f"/conversations/{conversation_id}/reply")

    assert response.status_code == 200
    body = response.json()
    assert body["user_message"] == stored_user
    assert body["assistant_message"]["role"] == "assistant"
    assert body["assistant_message"]["content"] == "You said: I like green tea"
    assert provider.requests[-1] == [
        draft_system_message(),
        ChatMessage(role="user", content="I like green tea"),
    ]

    stored = await _stored(client, conversation_id)
    assert [(m["role"], m["content"]) for m in stored["messages"]] == [  # type: ignore[attr-defined]
        ("user", "I like green tea"),
        ("assistant", "You said: I like green tea"),
    ]
    updated_at = datetime.fromisoformat(str(stored["updated_at"]))
    assert updated_at > datetime.fromisoformat(stored_user["created_at"])


async def test_a_conversation_that_has_a_reply_returns_409(client: AsyncClient) -> None:
    conversation_id = await _new_conversation(client)
    await client.post(f"/conversations/{conversation_id}/messages", json={"content": "hello"})

    response = await client.post(f"/conversations/{conversation_id}/reply")

    assert response.status_code == 409
    assert response.json() == {"detail": "There is no unanswered message to reply to."}
    assert len((await _stored(client, conversation_id))["messages"]) == 2  # type: ignore[arg-type]


async def test_an_empty_conversation_returns_409(client: AsyncClient) -> None:
    conversation_id = await _new_conversation(client)

    response = await client.post(f"/conversations/{conversation_id}/reply")

    assert response.status_code == 409
    assert (await _stored(client, conversation_id))["messages"] == []


async def test_a_missing_conversation_returns_404(client: AsyncClient) -> None:
    response = await client.post(f"/conversations/{uuid.uuid4()}/reply")

    assert response.status_code == 404
    assert response.json() == {"detail": "Conversation not found."}


async def test_a_second_provider_failure_stores_nothing_new(
    client: AsyncClient, provider: SwitchableProvider
) -> None:
    conversation_id = await _failed_send(client, provider, "hello")
    before = await _stored(client, conversation_id)
    provider.failing = True

    response = await client.post(f"/conversations/{conversation_id}/reply")

    assert response.status_code == 502
    assert response.json() == {"detail": "The language model provider could not be reached."}
    assert await _stored(client, conversation_id) == before


async def test_a_reply_returns_the_memories_used_as_sending_does(
    client: AsyncClient, provider: SwitchableProvider
) -> None:
    first = await _new_conversation(client)
    await client.post(
        f"/conversations/{first}/messages", json={"content": "I prefer short answers."}
    )
    sent = await client.post(
        f"/conversations/{await _new_conversation(client)}/messages",
        json={"content": "What is the capital of Canada?"},
    )
    retried = await _failed_send(client, provider, "What is the capital of Canada?")

    response = await client.post(f"/conversations/{retried}/reply")

    assert response.status_code == 200
    [used] = response.json()["memories_used"]
    assert used["content"] == "The user prefers short answers."
    assert used["applies_to_every_reply"] is True
    assert response.json()["memories_used"] == sent.json()["memories_used"]
