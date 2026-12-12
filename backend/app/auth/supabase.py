"""Checks Supabase access tokens against the issuer's public keys."""

import asyncio
import json
import time
from typing import Any

import httpx
import jwt
from jwt import PyJWK, PyJWKSet

from app.auth.base import AuthError, AuthIdentity

# Only asymmetric algorithms: a token signed with a shared secret is refused.
ALLOWED_ALGORITHMS = ("ES256", "RS256", "EdDSA")
# How long the keys are kept before they are read again.
KEYS_TTL_SECONDS = 600
# A token with an unknown key id makes the keys be read again, at most this often.
REFRESH_GAP_SECONDS = 30
REQUIRED_CLAIMS = ["exp", "iat", "sub", "iss", "aud"]
INVALID = "The token is not valid."


def _text(value: object) -> str | None:
    return value.strip() if isinstance(value, str) and value.strip() else None


class SupabaseAuthProvider:
    """Verifies the signature, issuer, audience and expiry of a Supabase access token.

    The public keys come from ``{issuer}/.well-known/jwks.json`` and are kept for
    a while. It never calls the Supabase API and needs no secret. `transport`
    lets the tests serve the keys without a network.
    """

    def __init__(
        self,
        issuer: str,
        audience: str,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
        leeway_seconds: int = 30,
    ) -> None:
        self._issuer = issuer.rstrip("/")
        self._audience = audience
        self._jwks_url = f"{self._issuer}/.well-known/jwks.json"
        self._transport = transport
        self._leeway = leeway_seconds
        self._keys: dict[str, PyJWK] = {}
        self._fetched_at = 0.0
        self._lock = asyncio.Lock()

    async def _fetch_keys(self) -> None:
        async with httpx.AsyncClient(transport=self._transport, timeout=10) as client:
            try:
                response = await client.get(self._jwks_url)
                response.raise_for_status()
                data: Any = response.json()
            except httpx.HTTPError, json.JSONDecodeError:
                raise AuthError("The sign-in keys could not be read.") from None
        try:
            key_set = PyJWKSet.from_dict(data)
        except jwt.PyJWKSetError:
            raise AuthError("The sign-in keys could not be read.") from None
        self._keys = {
            key.key_id: key
            for key in key_set.keys
            if key.key_id and key.algorithm_name in ALLOWED_ALGORITHMS
        }
        self._fetched_at = time.monotonic()

    async def _key(self, key_id: str) -> PyJWK:
        async with self._lock:
            age = time.monotonic() - self._fetched_at
            stale = not self._keys or age > KEYS_TTL_SECONDS
            unknown = key_id not in self._keys and age > REFRESH_GAP_SECONDS
            if stale or unknown:
                await self._fetch_keys()
        key = self._keys.get(key_id)
        if key is None:
            raise AuthError(INVALID)
        return key

    async def verify(self, token: str) -> AuthIdentity:
        try:
            header = jwt.get_unverified_header(token)
        except jwt.InvalidTokenError:
            raise AuthError(INVALID) from None
        algorithm = header.get("alg")
        key_id = header.get("kid")
        if algorithm not in ALLOWED_ALGORITHMS or not isinstance(key_id, str):
            raise AuthError(INVALID)
        key = await self._key(key_id)
        if key.algorithm_name != algorithm:
            raise AuthError(INVALID)
        try:
            claims: dict[str, Any] = jwt.decode(
                token,
                key=key,
                algorithms=[algorithm],
                audience=self._audience,
                issuer=self._issuer,
                leeway=self._leeway,
                options={"require": REQUIRED_CLAIMS},
            )
        except jwt.ExpiredSignatureError:
            raise AuthError("The token has expired.") from None
        except jwt.InvalidTokenError:
            raise AuthError(INVALID) from None

        subject = _text(claims.get("sub"))
        if subject is None:
            raise AuthError(INVALID)
        metadata = claims.get("user_metadata")
        metadata = metadata if isinstance(metadata, dict) else {}
        return AuthIdentity(
            subject=subject,
            email=_text(claims.get("email")),
            display_name=_text(metadata.get("full_name")) or _text(metadata.get("name")),
            email_confirmed=metadata.get("email_verified") is True,
        )
