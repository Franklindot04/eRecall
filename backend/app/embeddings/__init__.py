"""Embedding providers and the factory that picks one from the settings."""

from app.config import ConfigurationError, Settings
from app.embeddings.base import EmbeddingError, EmbeddingProvider
from app.embeddings.compatible import CompatibleEmbeddingProvider
from app.embeddings.fake import FAKE_EMBEDDING_MODEL, FakeEmbeddingProvider, fake_embedding


def build_embedding_provider(settings: Settings) -> EmbeddingProvider:
    """Return the embedding provider that goes with ERECALL_LLM_PROVIDER.

    "fake" gives FakeEmbeddingProvider. "compatible" uses the same base URL and
    key as the chat provider, with the model in ERECALL_EMBEDDING_MODEL.
    """
    if settings.llm_provider == "fake":
        return FakeEmbeddingProvider()

    missing = [
        name
        for name, value in (
            ("ERECALL_LLM_BASE_URL", settings.llm_base_url),
            ("ERECALL_LLM_API_KEY", settings.llm_api_key),
            ("ERECALL_EMBEDDING_MODEL", settings.embedding_model),
        )
        if value is None
    ]
    if missing or not (settings.llm_base_url and settings.llm_api_key and settings.embedding_model):
        raise ConfigurationError(
            'ERECALL_LLM_PROVIDER is "compatible" but these settings are missing: '
            + ", ".join(missing or ["ERECALL_EMBEDDING_MODEL"])
            + ". Add them to backend/.env or the environment."
        )
    return CompatibleEmbeddingProvider(
        base_url=settings.llm_base_url,
        api_key=settings.llm_api_key,
        model=settings.embedding_model,
        timeout_seconds=settings.llm_timeout_seconds,
    )


__all__ = [
    "FAKE_EMBEDDING_MODEL",
    "CompatibleEmbeddingProvider",
    "EmbeddingError",
    "EmbeddingProvider",
    "FakeEmbeddingProvider",
    "build_embedding_provider",
    "fake_embedding",
]
