"""An extractor that asks a language model, through the chat provider, for memories."""

import json
import logging
import re
from collections.abc import Sequence
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError

from app.db.models import MAX_MEMORY_LENGTH
from app.memory.base import MemoryCandidate
from app.observability.metrics import extraction_failures
from app.providers import ChatMessage, ChatProvider, ProviderError

logger = logging.getLogger(__name__)

MAX_MEMORIES_PER_MESSAGE = 5
RECENT_MESSAGE_LIMIT = 6

SYSTEM_INSTRUCTION = f"""\
You find facts about the user that are worth remembering in later conversations.
Read the new user message. Use the recent conversation only to understand it.

Reply with one JSON object and nothing else, in this form:
{{"memories": [{{"type": "preference", "content": "The user likes green tea.", \
"confidence": 0.9}}]}}

Types:
1. fact: who the user is and their situation, such as their name, job, where they live \
and family.
2. preference: what the user likes, dislikes or prefers.
3. event: something that happened to the user, or is planned, at a point in time.
4. goal: something the user is working towards or learning.

Rules:
1. "type" is one of "fact", "preference", "event" or "goal".
2. "content" is one short sentence about the user, written in the third person, \
starting with "The user".
3. "confidence" is a number from 0 to 1: how sure you are that it is true and will stay true.
4. Keep only durable facts about the user: who they are, what they like or dislike, \
important events in their life, and their goals.
5. Leave out small talk, questions, one-off requests and anything that is not about the user.
6. When the user says something about them has ended or changed, write the new \
situation as a memory, for example "The user has stopped learning Rust." or \
"The user now lives in Berlin."
7. Add "every_reply": true only to a preference about how the user wants replies: \
their length, tone, format or language, or things to leave out of replies. Leave it \
out, or set it to false, for everything else. For example, "Please keep your answers \
short." gives {{"type": "preference", "content": "The user wants short answers.", \
"confidence": 0.9, "every_reply": true}}.
8. Return at most {MAX_MEMORIES_PER_MESSAGE} items.
9. If there is nothing worth keeping, reply with {{"memories": []}}."""

_FENCE = re.compile(r"^```[\w-]*\s*\n?(?P<body>.*?)\n?\s*```$", re.DOTALL)

ContentText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_MEMORY_LENGTH)
]


class _MemoryItem(BaseModel):
    """One item of the model's reply. Values out of range are rejected, not adjusted."""

    model_config = ConfigDict(extra="ignore")

    type: Literal["fact", "preference", "event", "goal"]
    content: ContentText
    confidence: Annotated[float, Field(ge=0, le=1, strict=True)]
    # Anything but JSON true, including a missing value, counts as false.
    every_reply: Any = False


def _format_prompt(message: str, recent: Sequence[ChatMessage]) -> str:
    lines = [f"{m.role}: {m.content}" for m in recent if m.role != "system"]
    context = "\n".join(lines) if lines else "(none)"
    return f"Recent conversation:\n{context}\n\nNew user message:\n{message}"


def strip_code_fence(text: str) -> str:
    """Return the text inside a fenced block that wraps the whole reply, else the text."""
    text = text.strip()
    fenced = _FENCE.match(text)
    if fenced is not None:
        return fenced.group("body").strip()
    return text


def _has_memory_list(text: str) -> bool:
    """True when the reply is a JSON object with a "memories" list."""
    try:
        body = json.loads(strip_code_fence(text))
    except ValueError:
        return False
    return isinstance(body, dict) and isinstance(body.get("memories"), list)


def parse_memories(text: str, limit: int = MAX_MEMORIES_PER_MESSAGE) -> list[MemoryCandidate]:
    """Read the model's reply. Anything that does not fit the expected shape is dropped."""
    text = strip_code_fence(text)

    try:
        body = json.loads(text)
    except ValueError:
        return []
    if not isinstance(body, dict) or not isinstance(body.get("memories"), list):
        return []

    candidates: list[MemoryCandidate] = []
    for raw in body["memories"]:
        try:
            item = _MemoryItem.model_validate(raw)
        except ValidationError:
            continue
        candidate = MemoryCandidate(
            item.type, item.content, item.confidence, every_reply=item.every_reply is True
        )
        if candidate not in candidates:
            candidates.append(candidate)
        if len(candidates) >= limit:
            break
    return candidates


class LanguageModelMemoryExtractor:
    """Sends the new user message and some recent context to the chat provider.

    Never raises for a provider failure or a reply it cannot read: it returns
    no memories instead, and counts the failure.
    """

    def __init__(
        self,
        provider: ChatProvider,
        *,
        max_items: int = MAX_MEMORIES_PER_MESSAGE,
        recent_limit: int = RECENT_MESSAGE_LIMIT,
    ) -> None:
        self._provider = provider
        self._max_items = max_items
        self._recent_limit = recent_limit

    async def extract(self, message: str, recent: Sequence[ChatMessage]) -> list[MemoryCandidate]:
        context = list(recent)[-self._recent_limit :] if self._recent_limit else []
        request = [
            ChatMessage(role="system", content=SYSTEM_INSTRUCTION),
            ChatMessage(role="user", content=_format_prompt(message, context)),
        ]
        try:
            reply = await self._provider.reply(request)
        except ProviderError as error:
            extraction_failures.add(1, {"reason": "provider_error"})
            logger.warning("Memory extraction request failed (%s)", type(error).__name__)
            return []
        if not _has_memory_list(reply.content):
            extraction_failures.add(1, {"reason": "unreadable_reply"})
            logger.warning("Memory extraction reply could not be read")
            return []
        return parse_memories(reply.content, self._max_items)
