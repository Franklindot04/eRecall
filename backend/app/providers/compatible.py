"""A provider for services that speak the chat completions format."""

from collections.abc import Sequence
from typing import Any

import httpx
from pydantic import SecretStr

from app.providers.base import ChatMessage, ChatReply, ProviderError


class CompatibleChatProvider:
    """Sends the conversation to {base_url}/chat/completions and reads the reply.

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
        self._url = base_url.rstrip("/") + "/chat/completions"
        self._api_key = api_key
        self._model = model
        self._timeout = httpx.Timeout(timeout_seconds, connect=min(10.0, timeout_seconds))
        self._transport = transport

    def __repr__(self) -> str:
        return f"CompatibleChatProvider(url={self._url!r}, model={self._model!r})"

    async def reply(self, messages: Sequence[ChatMessage]) -> ChatReply:
        payload = {
            "model": self._model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
        }
        headers = {"Authorization": f"Bearer {self._api_key.get_secret_value()}"}

        try:
            async with httpx.AsyncClient(
                timeout=self._timeout, transport=self._transport
            ) as client:
                response = await client.post(self._url, json=payload, headers=headers)
        except httpx.TimeoutException:
            raise ProviderError(
                "The language model provider did not answer in time.", kind="timeout"
            ) from None
        except httpx.HTTPError:
            raise ProviderError(
                "The language model provider could not be reached.", kind="connection"
            ) from None

        if response.status_code >= 400:
            raise ProviderError(
                f"The language model provider returned an error (status {response.status_code}).",
                kind="status",
                status_code=response.status_code,
            )

        try:
            body: Any = response.json()
            content = body["choices"][0]["message"]["content"]
        except ValueError, KeyError, IndexError, TypeError:
            raise ProviderError(
                "The language model provider sent a reply that could not be read.",
                kind="unreadable",
            ) from None

        if not isinstance(content, str) or not content.strip():
            raise ProviderError("The language model provider sent an empty reply.", kind="empty")

        model = body.get("model") if isinstance(body, dict) else None
        return ChatReply(content=content, model=model if isinstance(model, str) else self._model)
