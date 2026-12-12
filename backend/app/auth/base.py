"""The interface every auth provider implements."""

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True, slots=True)
class AuthIdentity:
    """Who a verified token belongs to.

    `subject` is the provider's stable id for the account. `email` and
    `display_name` are None when the token does not carry them.
    """

    subject: str
    email: str | None
    display_name: str | None
    email_confirmed: bool


class AuthError(Exception):
    """A token could not be verified. The message is safe to send back."""


class AuthProvider(Protocol):
    """Verifies a bearer token and says whose it is."""

    async def verify(self, token: str) -> AuthIdentity:
        """Return the identity in the token, or raise AuthError."""
        ...
