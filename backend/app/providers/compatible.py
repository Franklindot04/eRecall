"""A provider for services that speak the chat completions format."""

import json
from collections.abc import AsyncGenerator, Sequence
from typing import Any

import httpx
from pydantic import SecretStr

from app.providers.base import ChatMessage, ChatReply, ChatStream, ProviderError


def _unreadable() -> ProviderError:
    return ProviderError(
        "The language model provider sent a reply that could not be read.", kind="unreadable"
    )


def _status_error(status_code: int) -> ProviderError:
    return ProviderError(
        f"The language model provider returned an error (status {status_code}).",
        kind="status",
        status_code=status_code,
    )


def _stream_piece(chunk: Any) -> tuple[str, str | None]:
    """The text and the model name in one streamed chunk. Either may be missing."""
    if not isinstance(chunk, dict):
        raise _unreadable()
    if "error" in chunk:
        raise ProviderError("The language model provider stopped with an error.", kind="status")
    model = chunk.get("model")
    choices = chunk.get("choices")
    if not choices:
        # A chunk without choices, such as one with usage figures, holds no text.
        return "", model if isinstance(model, str) else None
    try:
        delta = choices[0].get("delta") or {}
        text = delta.get("content") or ""
    except AttributeError, IndexError, KeyError, TypeError:
        raise _unreadable() from None
    if not isinstance(text, str):
        raise _unreadable()
    return text, model if isinstance(model, str) else None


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
            raise _status_error(response.status_code)

        try:
            body: Any = response.json()
            content = body["choices"][0]["message"]["content"]
        except ValueError, KeyError, IndexError, TypeError:
            raise _unreadable() from None

        if not isinstance(content, str) or not content.strip():
            raise ProviderError("The language model provider sent an empty reply.", kind="empty")

        model = body.get("model") if isinstance(body, dict) else None
        return ChatReply(content=content, model=model if isinstance(model, str) else self._model)

    def stream(self, messages: Sequence[ChatMessage]) -> ChatStream:
        return ChatStream(self._model, lambda stream: self._read_stream(messages, stream))

    async def _read_stream(
        self, messages: Sequence[ChatMessage], stream: ChatStream
    ) -> AsyncGenerator[str]:
        """Asks for a streamed reply and yields its text as the server-sent lines arrive.

        Each line "data: {...}" holds one chunk; "data: [DONE]" ends the reply.
        Other lines, such as comments and blank lines, are skipped.
        """
        payload = {
            "model": self._model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "stream": True,
        }
        headers = {
            "Authorization": f"Bearer {self._api_key.get_secret_value()}",
            "Accept": "text/event-stream",
        }
        wrote = False
        try:
            async with (
                httpx.AsyncClient(timeout=self._timeout, transport=self._transport) as client,
                client.stream("POST", self._url, json=payload, headers=headers) as response,
            ):
                if response.status_code >= 400:
                    raise _status_error(response.status_code)
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = line.removeprefix("data:").strip()
                    if data == "[DONE]":
                        break
                    try:
                        chunk: Any = json.loads(data)
                    except ValueError:
                        raise _unreadable() from None
                    text, model = _stream_piece(chunk)
                    if model:
                        stream.model = model
                    if text:
                        wrote = True
                        yield text
        except httpx.TimeoutException:
            raise ProviderError(
                "The language model provider did not answer in time.", kind="timeout"
            ) from None
        except httpx.HTTPError:
            raise ProviderError(
                "The language model provider could not be reached.", kind="connection"
            ) from None

        if not wrote:
            raise ProviderError("The language model provider sent an empty reply.", kind="empty")
