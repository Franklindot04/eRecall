"""The interface every chat provider implements."""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal, Protocol

ChatRole = Literal["system", "user", "assistant"]


@dataclass(frozen=True, slots=True)
class ChatMessage:
    """One message sent to a provider."""

    role: ChatRole
    content: str


@dataclass(frozen=True, slots=True)
class ChatReply:
    """The provider's reply and the name of the model that wrote it."""

    content: str
    model: str


class ProviderError(Exception):
    """A provider could not produce a reply.

    The message is plain text that is safe to show to the user. It never holds
    credentials.
    """


class ChatProvider(Protocol):
    """Something that turns a conversation into the next assistant reply."""

    async def reply(self, messages: Sequence[ChatMessage]) -> ChatReply:
        """Return the next assistant reply for the conversation so far."""
        ...
