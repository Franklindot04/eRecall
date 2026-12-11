"""A provider that answers without any network call."""

import asyncio
import re
from collections.abc import AsyncGenerator, Sequence

from app.providers.base import ChatMessage, ChatReply, ChatStream, ProviderError

FAKE_MODEL_NAME = "fake-echo"

# A word with the spaces after it, or spaces at the very start.
_PIECE = re.compile(r"\S+\s*|\s+")


def fake_pieces(text: str) -> list[str]:
    """Split a text into the small pieces the fake provider streams. Joined, they are the text."""
    return _PIECE.findall(text)


class FakeChatProvider:
    """Replies with a fixed text built from the last user message.

    Used by default for local work and in tests, so nothing leaves the machine.
    A streamed reply comes one word at a time, with `stream_delay_ms` between
    the words.
    """

    def __init__(self, stream_delay_ms: int = 0) -> None:
        self._delay = stream_delay_ms / 1000

    def _content(self, messages: Sequence[ChatMessage]) -> str:
        for message in reversed(messages):
            if message.role == "user":
                return f"You said: {message.content}"
        raise ProviderError("There is no user message to reply to.")

    async def reply(self, messages: Sequence[ChatMessage]) -> ChatReply:
        return ChatReply(content=self._content(messages), model=FAKE_MODEL_NAME)

    def stream(self, messages: Sequence[ChatMessage]) -> ChatStream:
        return ChatStream(FAKE_MODEL_NAME, lambda _: self._pieces(messages))

    async def _pieces(self, messages: Sequence[ChatMessage]) -> AsyncGenerator[str]:
        for piece in fake_pieces(self._content(messages)):
            await asyncio.sleep(self._delay)
            yield piece
