"""Wrappers that put a span and error metrics around every provider call."""

import time
from collections.abc import Sequence

from opentelemetry.trace import Status, StatusCode

from app.embeddings import EmbeddingError, EmbeddingProvider
from app.observability.metrics import provider_errors, tracer
from app.providers import ChatMessage, ChatProvider, ChatReply, ProviderError


def _error_kind(error: Exception) -> str:
    kind = getattr(error, "kind", None)
    return kind if isinstance(kind, str) else "other"


class TracedChatProvider:
    """Calls the wrapped chat provider inside a "chat.provider.request" span.

    The span holds the number of messages sent, the model that answered, the
    duration, and on failure the kind of failure and the HTTP status code.
    """

    def __init__(self, provider: ChatProvider) -> None:
        self._provider = provider

    @property
    def wrapped(self) -> ChatProvider:
        return self._provider

    async def reply(self, messages: Sequence[ChatMessage]) -> ChatReply:
        with tracer.start_as_current_span(
            "chat.provider.request", record_exception=False, set_status_on_exception=False
        ) as span:
            span.set_attribute("erecall.messages", len(messages))
            started = time.perf_counter()
            try:
                reply = await self._provider.reply(messages)
            except ProviderError as error:
                kind = _error_kind(error)
                span.set_attribute("error.type", kind)
                if error.status_code is not None:
                    span.set_attribute("http.response.status_code", error.status_code)
                span.set_status(Status(StatusCode.ERROR))
                provider_errors.add(1, {"provider": "chat", "kind": kind})
                raise
            finally:
                span.set_attribute("erecall.duration_ms", (time.perf_counter() - started) * 1000)
            span.set_attribute("gen_ai.response.model", reply.model)
            return reply


class TracedEmbeddingProvider:
    """Calls the wrapped embedding provider inside an "embedding.request" span.

    The span holds the number of texts, the model name, the duration, and on
    failure the kind of failure and the HTTP status code.
    """

    def __init__(self, embedder: EmbeddingProvider) -> None:
        self._embedder = embedder
        self.model = embedder.model

    @property
    def wrapped(self) -> EmbeddingProvider:
        return self._embedder

    async def embed(self, texts: Sequence[str]) -> list[list[float]]:
        with tracer.start_as_current_span(
            "embedding.request", record_exception=False, set_status_on_exception=False
        ) as span:
            span.set_attribute("erecall.texts", len(texts))
            span.set_attribute("gen_ai.request.model", self.model)
            started = time.perf_counter()
            try:
                return await self._embedder.embed(texts)
            except Exception as error:
                kind = _error_kind(error) if isinstance(error, EmbeddingError) else "other"
                span.set_attribute("error.type", kind)
                status_code = getattr(error, "status_code", None)
                if isinstance(status_code, int):
                    span.set_attribute("http.response.status_code", status_code)
                span.set_status(Status(StatusCode.ERROR))
                provider_errors.add(1, {"provider": "embedding", "kind": kind})
                raise
            finally:
                span.set_attribute("erecall.duration_ms", (time.perf_counter() - started) * 1000)
