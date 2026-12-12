"""The auth providers: Supabase tokens checked against a JWKS served by the test,
and the fake provider."""

import json
import time
import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.ec import EllipticCurvePrivateKey
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from jwt.algorithms import ECAlgorithm

from app.auth import (
    AuthError,
    FakeAuthProvider,
    SupabaseAuthProvider,
    build_auth_provider,
)
from app.config import ConfigurationError, Settings
from app.main import create_app
from app.providers import FakeChatProvider
from tests.conftest import _clear_tables

ISSUER = "https://project.example.test/auth/v1"
AUDIENCE = "authenticated"
KEY_ID = "test-key-1"


def _private_key() -> EllipticCurvePrivateKey:
    return ec.generate_private_key(ec.SECP256R1())


def _jwk(key: EllipticCurvePrivateKey, key_id: str = KEY_ID) -> dict[str, Any]:
    data: dict[str, Any] = json.loads(ECAlgorithm.to_jwk(key.public_key()))
    return {**data, "kid": key_id, "alg": "ES256", "use": "sig"}


class JwksServer:
    """Serves a JWKS document and counts how often it is read."""

    def __init__(self, keys: list[dict[str, Any]]) -> None:
        self.keys = keys
        self.reads = 0

    def transport(self) -> httpx.MockTransport:
        def handler(request: httpx.Request) -> httpx.Response:
            assert str(request.url) == f"{ISSUER}/.well-known/jwks.json"
            self.reads += 1
            return httpx.Response(200, json={"keys": self.keys})

        return httpx.MockTransport(handler)


SUBJECT = str(uuid.uuid4())


def _claims(**changes: Any) -> dict[str, Any]:
    now = int(time.time())
    claims: dict[str, Any] = {
        "sub": SUBJECT,
        "iss": ISSUER,
        "aud": AUDIENCE,
        "iat": now,
        "exp": now + 3600,
        "email": "sam@example.com",
        "role": "authenticated",
        "user_metadata": {"full_name": "Sam Example", "email_verified": True},
    }
    claims.update(changes)
    return {name: value for name, value in claims.items() if value is not None}


def _token(key: EllipticCurvePrivateKey, key_id: str = KEY_ID, **changes: Any) -> str:
    return jwt.encode(_claims(**changes), key, algorithm="ES256", headers={"kid": key_id})


@pytest.fixture
def key() -> EllipticCurvePrivateKey:
    return _private_key()


@pytest.fixture
def server(key: EllipticCurvePrivateKey) -> JwksServer:
    return JwksServer([_jwk(key)])


@pytest.fixture
def provider(server: JwksServer) -> SupabaseAuthProvider:
    return SupabaseAuthProvider(ISSUER, AUDIENCE, transport=server.transport(), leeway_seconds=0)


async def test_a_valid_token_gives_the_identity(
    provider: SupabaseAuthProvider, key: EllipticCurvePrivateKey
) -> None:
    identity = await provider.verify(_token(key))

    assert identity.subject == SUBJECT
    assert identity.email == "sam@example.com"
    assert identity.display_name == "Sam Example"
    assert identity.email_confirmed is True


async def test_an_unconfirmed_email_is_reported(
    provider: SupabaseAuthProvider, key: EllipticCurvePrivateKey
) -> None:
    identity = await provider.verify(_token(key, user_metadata={"email_verified": False}))

    assert identity.email_confirmed is False
    assert identity.display_name is None


async def test_an_expired_token_is_refused(
    provider: SupabaseAuthProvider, key: EllipticCurvePrivateKey
) -> None:
    past = int(time.time()) - 120
    with pytest.raises(AuthError, match="expired"):
        await provider.verify(_token(key, iat=past - 3600, exp=past))


async def test_a_token_from_another_issuer_is_refused(
    provider: SupabaseAuthProvider, key: EllipticCurvePrivateKey
) -> None:
    with pytest.raises(AuthError):
        await provider.verify(_token(key, iss="https://other.example.test/auth/v1"))


async def test_a_token_for_another_audience_is_refused(
    provider: SupabaseAuthProvider, key: EllipticCurvePrivateKey
) -> None:
    with pytest.raises(AuthError):
        await provider.verify(_token(key, aud="someone-else"))


async def test_a_token_signed_with_another_key_is_refused(provider: SupabaseAuthProvider) -> None:
    # Same key id as the served key, but a different private key.
    with pytest.raises(AuthError):
        await provider.verify(_token(_private_key()))


async def test_a_token_with_an_unknown_key_id_is_refused(
    provider: SupabaseAuthProvider, key: EllipticCurvePrivateKey
) -> None:
    with pytest.raises(AuthError):
        await provider.verify(_token(key, key_id="not-served"))


async def test_a_token_without_an_expiry_is_refused(
    provider: SupabaseAuthProvider, key: EllipticCurvePrivateKey
) -> None:
    claims = _claims()
    del claims["exp"]
    token = jwt.encode(claims, key, algorithm="ES256", headers={"kid": KEY_ID})
    with pytest.raises(AuthError):
        await provider.verify(token)


async def test_a_token_signed_with_a_shared_secret_is_refused() -> None:
    secret = "a-shared-secret-that-is-long-enough-for-hs256"
    server = JwksServer(
        [{"kty": "oct", "k": jwt.utils.base64url_encode(secret.encode()).decode(), "kid": KEY_ID}]
    )
    provider = SupabaseAuthProvider(ISSUER, AUDIENCE, transport=server.transport())
    token = jwt.encode(_claims(), secret, algorithm="HS256", headers={"kid": KEY_ID})

    with pytest.raises(AuthError):
        await provider.verify(token)
    assert server.reads == 0


@pytest.mark.parametrize("token", ["", "not-a-token", "a.b.c"])
async def test_a_malformed_token_is_refused(provider: SupabaseAuthProvider, token: str) -> None:
    with pytest.raises(AuthError):
        await provider.verify(token)


async def test_the_keys_are_read_once_and_kept(
    provider: SupabaseAuthProvider, server: JwksServer, key: EllipticCurvePrivateKey
) -> None:
    await provider.verify(_token(key))
    await provider.verify(_token(key, sub="another-subject"))

    assert server.reads == 1


async def test_unreadable_keys_refuse_the_token(key: EllipticCurvePrivateKey) -> None:
    transport = httpx.MockTransport(lambda _: httpx.Response(500, text="broken"))
    provider = SupabaseAuthProvider(ISSUER, AUDIENCE, transport=transport)

    with pytest.raises(AuthError, match="keys"):
        await provider.verify(_token(key))


# The fake provider


def _fake() -> FakeAuthProvider:
    return FakeAuthProvider(Settings(auth_provider="fake"))


async def test_the_fake_provider_reads_subject_and_email() -> None:
    identity = await _fake().verify("fake:sam:sam@example.com")

    assert identity.subject == "sam"
    assert identity.email == "sam@example.com"
    assert identity.email_confirmed is True


@pytest.mark.parametrize(
    "token", ["sam:sam@example.com", "fake:", "fake:sam", "fake::sam@example.com", "fake:sam:nope"]
)
async def test_the_fake_provider_refuses_other_tokens(token: str) -> None:
    with pytest.raises(AuthError):
        await _fake().verify(token)


def test_the_fake_provider_refuses_to_load_for_supabase() -> None:
    settings = Settings(auth_provider="supabase", auth_issuer=ISSUER)

    with pytest.raises(ConfigurationError, match="fake"):
        FakeAuthProvider(settings)


def test_supabase_needs_an_issuer() -> None:
    with pytest.raises(ConfigurationError, match="ERECALL_AUTH_ISSUER"):
        build_auth_provider(Settings(auth_provider="supabase", auth_issuer=None))


def test_supabase_is_built_from_the_settings() -> None:
    settings = Settings(auth_provider="supabase", auth_issuer=ISSUER + "/")

    assert isinstance(build_auth_provider(settings), SupabaseAuthProvider)
    assert settings.auth_issuer == ISSUER


# Through the API


@pytest.fixture
async def supabase_app(
    test_settings: Settings, provider: SupabaseAuthProvider
) -> AsyncIterator[FastAPI]:
    application = create_app(test_settings, provider=FakeChatProvider(), auth_provider=provider)
    await _clear_tables(application)
    yield application
    await _clear_tables(application)
    await application.state.engine.dispose()


async def test_the_api_accepts_a_valid_token_and_refuses_others(
    supabase_app: FastAPI, key: EllipticCurvePrivateKey
) -> None:
    async with AsyncClient(
        transport=ASGITransport(app=supabase_app), base_url="http://127.0.0.1"
    ) as client:
        good = await client.get("/profile", headers={"Authorization": f"Bearer {_token(key)}"})
        expired = await client.get(
            "/profile",
            headers={"Authorization": f"Bearer {_token(key, iat=1, exp=int(time.time()) - 60)}"},
        )
        fake = await client.get(
            "/profile", headers={"Authorization": "Bearer fake:sam:sam@example.com"}
        )

    assert good.status_code == 200
    assert good.json()["email"] == "sam@example.com"
    assert good.json()["is_guest"] is False
    assert expired.status_code == 401
    assert expired.headers["www-authenticate"] == "Bearer"
    assert fake.status_code == 401
