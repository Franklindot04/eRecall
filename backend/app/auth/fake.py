"""A made-up auth provider for tests and local work."""

from app.auth.base import AuthError, AuthIdentity
from app.config import ConfigurationError, Settings

FAKE_PREFIX = "fake:"


class FakeAuthProvider:
    """Accepts tokens of the form ``fake:<subject>:<email>``.

    Anyone can make such a token, so it refuses to load unless
    ERECALL_AUTH_PROVIDER is "fake". The email counts as confirmed.
    """

    def __init__(self, settings: Settings) -> None:
        if settings.auth_provider != "fake":
            raise ConfigurationError(
                'The fake auth provider only loads when ERECALL_AUTH_PROVIDER is "fake".'
            )

    async def verify(self, token: str) -> AuthIdentity:
        if not token.startswith(FAKE_PREFIX):
            raise AuthError("The token is not valid.")
        subject, separator, email = token.removeprefix(FAKE_PREFIX).partition(":")
        if not subject or not separator or "@" not in email or ":" in email:
            raise AuthError("The token is not valid.")
        return AuthIdentity(subject=subject, email=email, display_name=None, email_confirmed=True)
