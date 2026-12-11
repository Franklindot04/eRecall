"""Chat providers and the factory that picks one from the settings."""

from app.config import ConfigurationError, Settings
from app.providers.base import ChatMessage, ChatProvider, ChatReply, ChatStream, ProviderError
from app.providers.compatible import CompatibleChatProvider
from app.providers.fake import FakeChatProvider


def build_provider(settings: Settings) -> ChatProvider:
    """Return the provider named by ERECALL_LLM_PROVIDER."""
    if settings.llm_provider == "fake":
        return FakeChatProvider(stream_delay_ms=settings.fake_stream_delay_ms)

    missing = settings.missing_provider_settings()
    if missing or not (settings.llm_base_url and settings.llm_api_key and settings.llm_model):
        raise ConfigurationError(
            'ERECALL_LLM_PROVIDER is "compatible" but these settings are missing: '
            + ", ".join(
                missing or ["ERECALL_LLM_BASE_URL", "ERECALL_LLM_API_KEY", "ERECALL_LLM_MODEL"]
            )
            + ". Add them to backend/.env or the environment."
        )
    return CompatibleChatProvider(
        base_url=settings.llm_base_url,
        api_key=settings.llm_api_key,
        model=settings.llm_model,
        timeout_seconds=settings.llm_timeout_seconds,
    )


__all__ = [
    "ChatMessage",
    "ChatProvider",
    "ChatReply",
    "ChatStream",
    "CompatibleChatProvider",
    "FakeChatProvider",
    "ProviderError",
    "build_provider",
]
