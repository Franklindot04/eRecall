"""An embedding provider for services that speak the embeddings format."""

from collections.abc import Sequence
from typing import Any

import httpx
from pydantic import SecretStr

from app.embeddings.base import EmbeddingError
from app.vectors.base import EMBEDDING_DIMENSIONS


def _read_vector(item: Any) -> list[float]:
    embedding = item["embedding"]
    if not isinstance(embedding, list) or not all(
        isinstance(value, int | float) and not isinstance(value, bool) for value in embedding
    ):
        raise TypeError
    return [float(value) for value in embedding]


class CompatibleEmbeddingProvider:
    """Sends texts to {base_url}/embeddings and reads one vector per text.

    The API key is only placed in the Authorization header. It is never logged,
    and it never appears in an error message or a response.
    """

    def __init__(
        self,
        *,
        base_url: str,
        api_key: SecretStr,
        model: str,
        timeout_seconds: float = 60.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._url = base_url.rstrip("/") + "/embeddings"
        self._api_key = api_key
        self.model = model
        self._timeout = httpx.Timeout(timeout_seconds, connect=min(10.0, timeout_seconds))
        self._transport = transport

    def __repr__(self) -> str:
        return f"CompatibleEmbeddingProvider(url={self._url!r}, model={self.model!r})"

    async def embed(self, texts: Sequence[str]) -> list[list[float]]:
        if not texts:
            return []
        payload = {"model": self.model, "input": list(texts)}
        headers = {"Authorization": f"Bearer {self._api_key.get_secret_value()}"}

        try:
            async with httpx.AsyncClient(
                timeout=self._timeout, transport=self._transport
            ) as client:
                response = await client.post(self._url, json=payload, headers=headers)
        except httpx.TimeoutException:
            raise EmbeddingError(
                "The embedding provider did not answer in time.", kind="timeout"
            ) from None
        except httpx.HTTPError:
            raise EmbeddingError(
                "The embedding provider could not be reached.", kind="connection"
            ) from None

        if response.status_code >= 400:
            raise EmbeddingError(
                f"The embedding provider returned an error (status {response.status_code}).",
                kind="status",
                status_code=response.status_code,
            )

        try:
            body: Any = response.json()
            items = body["data"]
            if not isinstance(items, list):
                raise TypeError
            if all(isinstance(item, dict) and isinstance(item.get("index"), int) for item in items):
                items = sorted(items, key=lambda item: item["index"])
            vectors = [_read_vector(item) for item in items]
        except ValueError, KeyError, IndexError, TypeError:
            raise EmbeddingError(
                "The embedding provider sent a reply that could not be read.",
                kind="unreadable",
            ) from None

        if len(vectors) != len(texts):
            raise EmbeddingError(
                f"The embedding provider returned {len(vectors)} vectors for {len(texts)} texts.",
                kind="count",
            )
        for vector in vectors:
            if len(vector) != EMBEDDING_DIMENSIONS:
                raise EmbeddingError(
                    f"The embedding provider returned vectors with {len(vector)} dimensions; "
                    f"{EMBEDDING_DIMENSIONS} are needed.",
                    kind="dimensions",
                )
        return vectors
