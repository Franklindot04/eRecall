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
    credentials. `kind` names the failure for metrics: "timeout", "connection",
    "status", "unreadable", "empty" or "other". `status_code` is the HTTP status
    when the service answered with an error.
    """

    def __init__(self, message: str, *, kind: str = "other", status_code: int | None = None):
        super().__init__(message)
        self.kind = kind
        self.status_code = status_code


class ChatProvider(Protocol):
    """Something that turns a conversation into the next assistant reply."""

    async def reply(self, messages: Sequence[ChatMessage]) -> ChatReply:
        """Return the next assistant reply for the conversation so far."""
        ...
