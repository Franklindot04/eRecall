"""The interface every embedding provider implements."""

from collections.abc import Sequence
from typing import Protocol


class EmbeddingError(Exception):
    """An embedding provider could not turn texts into vectors.

    The message is plain text. It never holds credentials. `kind` names the
    failure for metrics: "timeout", "connection", "status", "unreadable",
    "count", "dimensions" or "other". `status_code` is the HTTP status when the
    service answered with an error.
    """

    def __init__(self, message: str, *, kind: str = "other", status_code: int | None = None):
        super().__init__(message)
        self.kind = kind
        self.status_code = status_code


class EmbeddingProvider(Protocol):
    """Something that turns texts into vectors that can be compared by meaning."""

    model: str
    """The name of the embedding model, stored with each vector."""

    async def embed(self, texts: Sequence[str]) -> list[list[float]]:
        """Return one vector per text, in the same order."""
        ...
