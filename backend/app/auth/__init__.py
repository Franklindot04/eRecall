"""Auth providers and the factory that picks one from the settings."""

from app.auth.base import AuthError, AuthIdentity, AuthProvider
from app.auth.fake import FakeAuthProvider
from app.auth.supabase import SupabaseAuthProvider
from app.config import ConfigurationError, Settings


def build_auth_provider(settings: Settings) -> AuthProvider:
    """Return the provider named by ERECALL_AUTH_PROVIDER."""
    if settings.auth_provider == "fake":
        return FakeAuthProvider(settings)
    if not settings.auth_issuer:
        raise ConfigurationError(
            'ERECALL_AUTH_PROVIDER is "supabase" but ERECALL_AUTH_ISSUER is not set. '
            "Add it to backend/.env or the environment."
        )
    return SupabaseAuthProvider(settings.auth_issuer, settings.auth_audience)


__all__ = [
    "AuthError",
    "AuthIdentity",
    "AuthProvider",
    "FakeAuthProvider",
    "SupabaseAuthProvider",
    "build_auth_provider",
]
