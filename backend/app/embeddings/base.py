"""The interface every embedding provider implements."""

from collections.abc import Sequence
from typing import Protocol


class EmbeddingError(Exception):
    """An embedding provider could not turn texts into vectors.

    The message is plain text. It never holds credentials.
    """


class EmbeddingProvider(Protocol):
    """Something that turns texts into vectors that can be compared by meaning."""

    model: str
    """The name of the embedding model, stored with each vector."""

    async def embed(self, texts: Sequence[str]) -> list[list[float]]:
        """Return one vector per text, in the same order."""
        ...
