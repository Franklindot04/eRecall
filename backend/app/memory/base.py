"""The interface every memory extractor implements."""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal, Protocol

from app.providers import ChatMessage

MemoryKind = Literal["fact", "preference", "event", "goal"]


@dataclass(frozen=True, slots=True)
class MemoryCandidate:
    """Something an extractor thinks is worth keeping about the user."""

    type: MemoryKind
    content: str
    confidence: float


class MemoryExtractor(Protocol):
    """Something that reads a new user message and finds memories in it."""

    async def extract(self, message: str, recent: Sequence[ChatMessage]) -> list[MemoryCandidate]:
        """Return the memories found in the new user message.

        `recent` holds the messages before it, oldest first, as context.
        """
        ...
