"""The interface every chat provider implements."""

from collections.abc import AsyncGenerator, AsyncIterator, Callable, Sequence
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


class ChatStream:
    """A reply that arrives in pieces.

    Iterating it gives the text pieces in order; joined, they are the whole
    reply. `model` names the model writing it: the one asked for at first, then
    the one the service reports, once it reports one. A failure while reading
    raises ProviderError. `aclose` stops reading early.
    """

    def __init__(self, model: str, read: Callable[[ChatStream], AsyncGenerator[str]]) -> None:
        self.model = model
        self._pieces = read(self)

    def __aiter__(self) -> AsyncIterator[str]:
        return self._pieces

    async def aclose(self) -> None:
        """Stop reading and let go of the connection, if any."""
        await self._pieces.aclose()


class ChatProvider(Protocol):
    """Something that turns a conversation into the next assistant reply."""

    async def reply(self, messages: Sequence[ChatMessage]) -> ChatReply:
        """Return the next assistant reply for the conversation so far."""
        ...

    def stream(self, messages: Sequence[ChatMessage]) -> ChatStream:
        """Return the next assistant reply as it is written, in pieces.

        Nothing is sent until the stream is iterated.
        """
        ...
