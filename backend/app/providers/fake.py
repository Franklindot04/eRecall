"""A provider that answers without any network call."""

from collections.abc import Sequence

from app.providers.base import ChatMessage, ChatReply, ProviderError

FAKE_MODEL_NAME = "fake-echo"


class FakeChatProvider:
    """Replies with a fixed text built from the last user message.

    Used by default for local work and in tests, so nothing leaves the machine.
    """

    async def reply(self, messages: Sequence[ChatMessage]) -> ChatReply:
        for message in reversed(messages):
            if message.role == "user":
                return ChatReply(content=f"You said: {message.content}", model=FAKE_MODEL_NAME)
        raise ProviderError("There is no user message to reply to.")
