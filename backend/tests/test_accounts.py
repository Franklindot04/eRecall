"""Signing in: 401 without a token, each user sees only their own rows, guests and
their limits, the take-over of the local user, and removing expired guests."""

import hashlib
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, text, update

from app.auth import AuthIdentity
from app.config import Settings
from app.db.models import Conversation, Memory, Message, User
from app.main import create_app
from app.maintenance.remove_empty_conversations import remove_empty_conversations
from app.maintenance.remove_expired_guests import remove_expired_guests
from app.providers import FakeChatProvider
from tests.conftest import (
    AUTH_HEADERS,
    TEST_EMAIL,
    TEST_SUBJECT,
    _clear_tables,
    auth_headers,
    build_app,
)
from tests.helpers import add_memories, local_user_id

SECOND = auth_headers("second-user", "sam@example.com")
OPEN_ROUTES = {("GET", "/health"), ("POST", "/auth/guest")}
UNKNOWN = str(uuid.uuid4())  # made fresh each run, so no row has it


def _client(app: FastAPI, headers: dict[str, str] = AUTH_HEADERS) -> AsyncClient:
    """A client signed in as the local user unless other headers are given."""
    return AsyncClient(
        transport=ASGITransport(app=app), base_url="http://127.0.0.1", headers=headers
    )


def _api_routes(app: FastAPI) -> set[tuple[str, str]]:
    """Every route of the API, read from its OpenAPI document."""
    paths: dict[str, dict[str, object]] = app.openapi()["paths"]
    return {(method.upper(), path) for path, methods in paths.items() for method in methods}


async def _user_id(app: FastAPI, subject: str) -> uuid.UUID:
    async with app.state.session_factory() as session:
        user_id: uuid.UUID = await session.scalar(
            select(User.id).where(User.auth_subject == subject)
        )
        return user_id


async def _user_count(app: FastAPI) -> int:
    async with app.state.session_factory() as session:
        count: int = await session.scalar(select(func.count()).select_from(User))
        return count


async def _start_guest(client: AsyncClient) -> dict[str, str]:
    response = await client.post("/auth/guest")
    assert response.status_code == 201
    return {"Authorization": f"Guest {response.json()['token']}"}


async def _new_conversation(client: AsyncClient, headers: dict[str, str]) -> str:
    response = await client.post("/conversations", headers=headers)
    assert response.status_code == 201
    conversation_id: str = response.json()["id"]
    return conversation_id


# 401 without a valid token


def _path(path: str) -> str:
    return path.replace("{conversation_id}", UNKNOWN).replace("{memory_id}", UNKNOWN)


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Authorization": ""},
        {"Authorization": "Bearer"},
        {"Authorization": "Bearer not-a-fake-token"},
        {"Authorization": "Basic c2FtOnNhbQ=="},
        {"Authorization": "Guest unknown-guest-token"},
    ],
)
async def test_every_route_but_health_and_guest_needs_a_token(
    app: FastAPI, headers: dict[str, str]
) -> None:
    routes = _api_routes(app) - OPEN_ROUTES
    assert len(routes) >= 14
    async with _client(app, headers) as client:
        for method, path in sorted(routes):
            body = {"content": "Hello"} if method in {"POST", "PATCH"} else None
            response = await client.request(method, _path(path), json=body)
            assert response.status_code == 401, (method, path)
            assert response.headers["www-authenticate"] == "Bearer"
        assert (await client.get("/health")).status_code == 200


# Each user sees only their own rows


# Every route checked below, so a new route has to be added here.
SCOPED_ROUTES = {
    ("POST", "/conversations"),
    ("GET", "/conversations"),
    ("GET", "/conversations/{conversation_id}"),
    ("DELETE", "/conversations/{conversation_id}"),
    ("POST", "/conversations/{conversation_id}/messages"),
    ("POST", "/conversations/{conversation_id}/reply"),
    ("POST", "/conversations/{conversation_id}/messages/stream"),
    ("POST", "/conversations/{conversation_id}/reply/stream"),
    ("GET", "/memories"),
    ("GET", "/memories/export"),
    ("PATCH", "/memories/{memory_id}"),
    ("DELETE", "/memories/{memory_id}"),
    ("GET", "/profile"),
    ("PATCH", "/profile"),
}


async def test_the_scoping_test_covers_every_route(app: FastAPI) -> None:
    assert _api_routes(app) - OPEN_ROUTES == SCOPED_ROUTES


async def test_one_users_rows_are_not_found_for_another(app: FastAPI) -> None:
    async with _client(app) as client:
        first_id = await local_user_id(app)
        conversation_id, [memory] = await add_memories(app, first_id, ["Likes green tea"])
        # A user message without a reply, so reply routes would otherwise work.
        own = await _new_conversation(client, AUTH_HEADERS)
        await client.patch("/profile", headers=AUTH_HEADERS, json={"display_name": "Alex"})

        second_conversation = await _new_conversation(client, SECOND)
        convo = f"/conversations/{conversation_id}"

        assert [c["id"] for c in (await client.get("/conversations", headers=SECOND)).json()] == [
            second_conversation
        ]
        for method, path, body in [
            ("GET", convo, None),
            ("DELETE", convo, None),
            ("POST", f"{convo}/messages", {"content": "Hello"}),
            ("POST", f"{convo}/reply", None),
            ("POST", f"{convo}/messages/stream", {"content": "Hello"}),
            ("POST", f"{convo}/reply/stream", None),
            ("PATCH", f"/memories/{memory.id}", {"content": "Likes coffee"}),
            ("DELETE", f"/memories/{memory.id}", None),
        ]:
            response = await client.request(method, path, headers=SECOND, json=body)
            assert response.status_code == 404, (method, path)

        assert (await client.get("/memories?status=all", headers=SECOND)).json() == []
        assert (
            await client.get(f"/memories?conversation_id={conversation_id}", headers=SECOND)
        ).json() == []
        assert (await client.get("/memories/export", headers=SECOND)).json() == {"memories": []}

        second_profile = (await client.get("/profile", headers=SECOND)).json()
        assert second_profile == {
            "display_name": None,
            "initials": None,
            "email": "sam@example.com",
            "is_guest": False,
        }
        renamed = await client.patch("/profile", headers=SECOND, json={"display_name": "Sam"})
        assert renamed.json()["display_name"] == "Sam"

        # The first user still has everything, unchanged.
        first_ids = {c["id"] for c in (await client.get("/conversations")).json()}
        assert first_ids == {str(conversation_id), own}
        memories = (await client.get("/memories")).json()
        assert [m["content"] for m in memories] == ["Likes green tea"]
        assert (await client.get("/profile")).json()["display_name"] == "Alex"
        assert (await client.get(convo)).status_code == 200


async def test_a_new_account_gets_its_own_user_once(app: FastAPI) -> None:
    before = await _user_count(app)
    async with _client(app, SECOND) as client:
        await client.get("/profile")
        await client.get("/conversations")

    assert await _user_count(app) == before + 1
    async with app.state.session_factory() as session:
        user = await session.scalar(select(User).where(User.auth_subject == "second-user"))
    assert user is not None
    assert user.email == "sam@example.com"
    assert user.is_guest is False
    assert user.last_seen_at is not None


async def test_the_stored_email_follows_the_token(app: FastAPI) -> None:
    async with _client(app) as client:
        await client.get("/profile", headers=auth_headers("second-user", "sam@example.com"))
        changed = await client.get(
            "/profile", headers=auth_headers("second-user", "sam.new@example.com")
        )

    assert changed.json()["email"] == "sam.new@example.com"


async def test_cors_allows_the_authorization_header(client: AsyncClient) -> None:
    response = await client.options(
        "/conversations",
        headers={
            "Origin": "http://127.0.0.1:3000",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        },
    )

    assert response.status_code == 200
    assert "authorization" in response.headers["access-control-allow-headers"].lower()


# Guests


@pytest.fixture
async def guest_app(test_settings: Settings) -> AsyncIterator[FastAPI]:
    settings = test_settings.model_copy(update={"guest_daily_messages": 2})
    application = build_app(settings)
    await _clear_tables(application)
    yield application
    await _clear_tables(application)
    await application.state.engine.dispose()


async def test_a_guest_token_is_returned_once_and_only_its_hash_is_kept(
    guest_app: FastAPI,
) -> None:
    async with _client(guest_app) as client:
        response = await client.post("/auth/guest")

    body = response.json()
    token = body["token"]
    assert len(token) >= 40
    assert body["daily_messages"] == 2
    expires = datetime.fromisoformat(body["expires_at"])
    assert timedelta(hours=23) < expires - datetime.now(UTC) <= timedelta(hours=24)
    async with guest_app.state.session_factory() as session:
        guest = await session.scalar(select(User).where(User.is_guest.is_(True)))
    assert guest is not None
    assert guest.guest_token_hash == hashlib.sha256(token.encode()).hexdigest()
    assert token not in {guest.guest_token_hash, guest.display_name, guest.auth_subject}
    assert guest.auth_subject is None


async def test_a_guest_can_chat_without_memories(app: FastAPI) -> None:
    guest_app = app
    async with _client(guest_app) as client:
        guest = await _start_guest(client)
        profile = (await client.get("/profile", headers=guest)).json()
        assert profile == {"display_name": None, "initials": None, "email": None, "is_guest": True}

        conversation_id = await _new_conversation(client, guest)
        guest_id = await _guest_id(guest_app)
        # A memory that would be sent with every reply, if guests had memories.
        async with guest_app.state.session_factory() as session:
            await add_memories(guest_app, guest_id, ["Prefers short answers"])
            await session.execute(
                update(Memory).where(Memory.user_id == guest_id).values(applies_to_every_reply=True)
            )
            await session.commit()

        sent = await client.post(
            f"/conversations/{conversation_id}/messages",
            headers=guest,
            json={"content": "Remember that I like green tea"},
        )
        assert sent.status_code == 201
        assert sent.json()["assistant_message"]["content"]
        assert sent.json()["memories_used"] == []

        async with client.stream(
            "POST",
            f"/conversations/{conversation_id}/messages/stream",
            headers=guest,
            json={"content": "Remember that my sister is called Robin"},
        ) as streamed:
            text_body = "".join([chunk async for chunk in streamed.aiter_text()])
        assert streamed.status_code == 200
        assert 'event: memories\ndata: {"memories":[]}' in text_body
        assert "event: done" in text_body

    async with guest_app.state.session_factory() as session:
        contents = set(
            await session.scalars(select(Memory.content).where(Memory.user_id == guest_id))
        )
    # Only the memory put there by the test: nothing was extracted.
    assert contents == {"Prefers short answers"}


async def _guest_id(app: FastAPI) -> uuid.UUID:
    async with app.state.session_factory() as session:
        guest_id: uuid.UUID = await session.scalar(
            select(User.id).where(User.is_guest.is_(True)).order_by(User.created_at.desc())
        )
        return guest_id


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/memories"),
        ("GET", "/memories/export"),
        ("PATCH", f"/memories/{UNKNOWN}"),
        ("DELETE", f"/memories/{UNKNOWN}"),
    ],
)
async def test_memories_routes_are_forbidden_for_guests(
    guest_app: FastAPI, method: str, path: str
) -> None:
    async with _client(guest_app) as client:
        guest = await _start_guest(client)
        body = {"content": "Likes tea"} if method == "PATCH" else None
        response = await client.request(method, path, headers=guest, json=body)

    assert response.status_code == 403
    assert "guests" in response.json()["detail"]


async def test_a_guest_reaches_the_daily_limit(guest_app: FastAPI) -> None:
    async with _client(guest_app) as client:
        guest = await _start_guest(client)
        conversation_id = await _new_conversation(client, guest)
        path = f"/conversations/{conversation_id}/messages"
        for number in range(1, 3):
            response = await client.post(path, headers=guest, json={"content": f"Hi {number}"})
            assert response.status_code == 201

        over = await client.post(path, headers=guest, json={"content": "One more"})
        over_stream = await client.post(f"{path}/stream", headers=guest, json={"content": "More"})
        other_conversation = await _new_conversation(client, guest)
        elsewhere = await client.post(
            f"/conversations/{other_conversation}/messages",
            headers=guest,
            json={"content": "Elsewhere"},
        )

        # Signed-in users have no limit.
        own = await _new_conversation(client, AUTH_HEADERS)
        for number in range(1, 4):
            response = await client.post(
                f"/conversations/{own}/messages",
                headers=AUTH_HEADERS,
                json={"content": f"Hi {number}"},
            )
            assert response.status_code == 201

    for response in (over, over_stream, elsewhere):
        assert response.status_code == 429
        assert "2 messages a day" in response.json()["detail"]
        assert "Sign in" in response.json()["detail"]
    async with guest_app.state.session_factory() as session:
        stored = await session.scalar(
            select(func.count())
            .select_from(Message)
            .join(Conversation)
            .where(Conversation.id == uuid.UUID(conversation_id))
        )
    # The two messages and their replies; the refused message was not stored.
    assert stored == 4


async def test_messages_older_than_a_day_do_not_count(guest_app: FastAPI) -> None:
    async with _client(guest_app) as client:
        guest = await _start_guest(client)
        conversation_id = await _new_conversation(client, guest)
        path = f"/conversations/{conversation_id}/messages"
        for number in range(1, 3):
            await client.post(path, headers=guest, json={"content": f"Hi {number}"})
        async with guest_app.state.engine.begin() as connection:
            await connection.execute(
                text("UPDATE messages SET created_at = now() - interval '25 hours'")
            )

        response = await client.post(path, headers=guest, json={"content": "Again"})

    assert response.status_code == 201


async def test_an_expired_guest_token_is_refused(guest_app: FastAPI) -> None:
    async with _client(guest_app) as client:
        guest = await _start_guest(client)
        assert (await client.get("/conversations", headers=guest)).status_code == 200
        async with guest_app.state.engine.begin() as connection:
            await connection.execute(
                text("UPDATE users SET created_at = now() - interval '25 hours' WHERE is_guest")
            )

        response = await client.get("/conversations", headers=guest)

    assert response.status_code == 401
    assert "guest session has ended" in response.json()["detail"]


async def test_one_guest_cannot_see_another_guests_conversation(guest_app: FastAPI) -> None:
    async with _client(guest_app) as client:
        first = await _start_guest(client)
        second = await _start_guest(client)
        conversation_id = await _new_conversation(client, first)

        response = await client.get(f"/conversations/{conversation_id}", headers=second)
        listed = await client.get("/conversations", headers=second)
        for_user = await client.get(f"/conversations/{conversation_id}")

    assert response.status_code == 404
    assert listed.json() == []
    assert for_user.status_code == 404


# Removing expired guests


async def _add_guest(app: FastAPI, hours_old: int, with_messages: bool) -> uuid.UUID:
    async with app.state.session_factory() as session:
        guest = User(
            display_name="",
            is_guest=True,
            guest_token_hash=uuid.uuid4().hex + uuid.uuid4().hex,
            created_at=datetime.now(UTC) - timedelta(hours=hours_old),
        )
        session.add(guest)
        if with_messages:
            conversation = Conversation(user=guest, title="Guest chat")
            session.add(Message(conversation=conversation, role="user", content="Hello"))
        await session.commit()
        return guest.id


async def test_expired_guests_are_removed_with_their_conversations(app: FastAPI) -> None:
    old = await _add_guest(app, hours_old=30, with_messages=True)
    recent = await _add_guest(app, hours_old=2, with_messages=True)
    async with _client(app, SECOND) as client:
        await client.get("/profile")
    async with app.state.engine.begin() as connection:
        # An old signed-in account is never removed.
        await connection.execute(
            text(
                "UPDATE users SET created_at = now() - interval '40 hours' "
                "WHERE auth_subject = 'second-user'"
            )
        )
    users_before = await _user_count(app)

    counted = await remove_expired_guests(app.state.session_factory, 24, dry_run=True)
    assert counted == 1
    assert await _user_count(app) == users_before

    removed = await remove_expired_guests(app.state.session_factory, 24)

    assert removed == 1
    async with app.state.session_factory() as session:
        remaining = set(await session.scalars(select(User.id)))
        owners = set(await session.scalars(select(Conversation.user_id)))
    assert old not in remaining
    assert recent in remaining
    assert await _user_id(app, "second-user") in remaining
    assert await local_user_id(app) in remaining
    assert owners == {recent}


async def test_empty_conversations_are_removed_per_user(app: FastAPI) -> None:
    async with _client(app) as client:
        await _new_conversation(client, AUTH_HEADERS)
        await _new_conversation(client, SECOND)
        await _new_conversation(client, SECOND)
    second_id = await _user_id(app, "second-user")

    only_second = await remove_empty_conversations(app.state.session_factory, user_id=second_id)
    assert only_second == 2
    assert await remove_empty_conversations(app.state.session_factory, dry_run=True) == 1
    assert await remove_empty_conversations(app.state.session_factory) == 1


# Taking over the local user


async def _release_local_user(app: FastAPI) -> uuid.UUID:
    """Make the local user one without an account, as after the first migrations."""
    local_id = await local_user_id(app)
    async with app.state.engine.begin() as connection:
        await connection.execute(
            update(User).where(User.id == local_id).values(auth_subject=None, email=None)
        )
    return local_id


async def _local_subject(app: FastAPI, local_id: uuid.UUID) -> str | None:
    async with app.state.session_factory() as session:
        subject: str | None = await session.scalar(
            select(User.auth_subject).where(User.id == local_id)
        )
        return subject


@pytest.fixture
async def claim_app(test_settings: Settings) -> AsyncIterator[FastAPI]:
    settings = test_settings.model_copy(update={"claim_local_data": True})
    application = build_app(settings)
    await _clear_tables(application)
    yield application
    # Gives the local user back its test subject.
    await _clear_tables(application)
    await application.state.engine.dispose()


async def test_the_first_account_takes_over_the_local_user_once(claim_app: FastAPI) -> None:
    local_id = await _release_local_user(claim_app)
    local_conversation, _ = await add_memories(claim_app, local_id, ["Likes green tea"])
    users_before = await _user_count(claim_app)
    owner = auth_headers("new-owner", "owner@example.com")

    async with _client(claim_app) as client:
        profile = (await client.get("/profile", headers=owner)).json()
        listed = (await client.get("/conversations", headers=owner)).json()
        memories = (await client.get("/memories", headers=owner)).json()
        later = (await client.get("/conversations", headers=SECOND)).json()

    assert profile["email"] == "owner@example.com"
    assert [c["id"] for c in listed] == [str(local_conversation)]
    assert [m["content"] for m in memories] == ["Likes green tea"]
    assert await _local_subject(claim_app, local_id) == "new-owner"
    # The second account got a new row and none of the local data.
    assert later == []
    assert await _user_count(claim_app) == users_before + 1


async def test_without_the_setting_the_local_user_is_left_alone(app: FastAPI) -> None:
    local_id = await _release_local_user(app)
    local_conversation, _ = await add_memories(app, local_id, ["Likes green tea"])
    users_before = await _user_count(app)

    async with _client(app) as client:
        listed = (
            await client.get(
                "/conversations", headers=auth_headers("new-owner", "owner@example.com")
            )
        ).json()

    assert listed == []
    assert await _local_subject(app, local_id) is None
    assert await _user_count(app) == users_before + 1
    async with app.state.session_factory() as session:
        owner = await session.scalar(
            select(Conversation.user_id).where(Conversation.id == local_conversation)
        )
    assert owner == local_id


class UnconfirmedAuth:
    """Signs in every token as one account whose email is not confirmed."""

    async def verify(self, token: str) -> AuthIdentity:
        return AuthIdentity(
            subject="unconfirmed",
            email="robin@example.com",
            display_name=None,
            email_confirmed=False,
        )


async def test_an_unconfirmed_email_does_not_take_over(test_settings: Settings) -> None:
    settings = test_settings.model_copy(update={"claim_local_data": True})
    application = create_app(settings, provider=FakeChatProvider(), auth_provider=UnconfirmedAuth())
    await _clear_tables(application)
    try:
        local_id = await _release_local_user(application)
        async with _client(application, {"Authorization": "Bearer anything"}) as client:
            assert (await client.get("/profile")).status_code == 200

        assert await _local_subject(application, local_id) is None
        assert await _user_id(application, "unconfirmed") != local_id
    finally:
        await _clear_tables(application)
        await application.state.engine.dispose()


async def test_the_test_subject_belongs_to_the_local_user(app: FastAPI) -> None:
    assert await _user_id(app, TEST_SUBJECT) == await local_user_id(app)
    async with _client(app) as client:
        assert (await client.get("/profile")).json()["email"] == TEST_EMAIL
