"""Decide what to do with a new memory that is close to memories already stored.

Given a new candidate, the user message it came from, and up to three of the
user's most similar active memories, a reconciler returns one decision:

1. keep: store the new memory.
2. skip: the new memory repeats an existing one, so it is not stored.
3. replace: store the new memory and archive the existing ones it updates or
   contradicts, or that the user's message says are no longer true.
"""

import json
import logging
import re
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal, Protocol

from app.memory.base import MemoryCandidate, MemoryKind
from app.memory.language_model import strip_code_fence
from app.providers import ChatMessage, ChatProvider, ProviderError

logger = logging.getLogger(__name__)

MAX_SIMILAR_MEMORIES = 3
FAKE_SKIP_SIMILARITY = 0.9
FAKE_REPLACE_SIMILARITY = 0.6
# The longest part of the user's message sent with a reconciliation request.
MAX_SOURCE_MESSAGE_LENGTH = 1000

_ENDING = re.compile(
    r"\b(?:stopped|no\s+longer|quit)\b"
    r"|\b(?:don't|don’t|dont|do\s+not)\b[^.!?\n]*\banymore\b",
    re.IGNORECASE,
)

Decision = Literal["keep", "skip", "replace"]


@dataclass(frozen=True, slots=True)
class SimilarMemory:
    """An active memory of the user that is close in meaning to a new candidate."""

    id: uuid.UUID
    type: MemoryKind
    content: str
    similarity: float


@dataclass(frozen=True, slots=True)
class Reconciliation:
    """What to do with a new candidate. `replace` lists the memories to archive."""

    decision: Decision
    replace: tuple[uuid.UUID, ...] = ()


KEEP = Reconciliation("keep")
SKIP = Reconciliation("skip")


class MemoryReconciler(Protocol):
    """Something that compares a new memory with similar stored ones."""

    async def reconcile(
        self, candidate: MemoryCandidate, similar: Sequence[SimilarMemory], message: str
    ) -> Reconciliation:
        """Return keep, skip, or replace with the ids of the memories to archive.

        `similar` holds at most three memories, most similar first. `message` is
        the text of the user message the candidate came from, so the reconciler
        can tell when the user said an existing memory is no longer true.
        """
        ...


def says_something_ended(message: str) -> bool:
    """True when the message holds a clear ending phrase, such as "stopped" or "no longer"."""
    return _ENDING.search(message) is not None


class FakeMemoryReconciler:
    """Decides with fixed rules and no network call.

    1. Skips a candidate when a stored memory of the same type has similarity 0.9 or more.
    2. Otherwise, when the user's message says something ended ("stopped", "no
       longer", "quit", "don't ... anymore"), replaces the stored memories with
       similarity 0.6 or more.
    3. Otherwise keeps it.

    Used with the fake chat provider for local work and in tests.
    """

    async def reconcile(
        self, candidate: MemoryCandidate, similar: Sequence[SimilarMemory], message: str
    ) -> Reconciliation:
        for memory in similar:
            if memory.type == candidate.type and memory.similarity >= FAKE_SKIP_SIMILARITY:
                return SKIP
        if says_something_ended(message):
            ended = tuple(m.id for m in similar if m.similarity >= FAKE_REPLACE_SIMILARITY)
            if ended:
                return Reconciliation("replace", ended)
        return KEEP


SYSTEM_INSTRUCTION = """\
You keep a list of things worth remembering about the user tidy.
You get the user's message, one new memory found in it, and a numbered list of \
existing memories that are close to it.

Reply with one JSON object and nothing else, in this form:
{"decision": "keep", "replace": []}

Rules:
1. "decision" is one of "keep", "skip" or "replace".
2. "skip" when the new memory says the same thing as an existing one and adds nothing.
3. "replace" only when the new memory updates or contradicts an existing one about \
the same thing, for example a new favourite colour or a changed job. List the numbers \
of the existing memories it replaces in "replace".
4. Use the user's message to judge whether an existing memory is no longer true, for \
example when the user says they stopped, no longer, moved, changed or finished \
something. Choose "replace" for those memories even if the new memory alone would not \
contradict them.
5. "keep" in every other case, including when the memories are about different things. \
When unsure, choose "keep".
6. "replace" is an empty list unless "decision" is "replace"."""


def _cut(message: str, limit: int = MAX_SOURCE_MESSAGE_LENGTH) -> str:
    message = message.strip()
    if len(message) <= limit:
        return message
    return message[:limit].rstrip() + "..."


def _format_prompt(
    candidate: MemoryCandidate, similar: Sequence[SimilarMemory], message: str
) -> str:
    lines = [
        f"{number}. ({memory.type}) {memory.content}"
        for number, memory in enumerate(similar, start=1)
    ]
    existing = "\n".join(lines)
    return (
        f"User message:\n{_cut(message)}\n\n"
        f"New memory:\n({candidate.type}) {candidate.content}\n\n"
        f"Existing memories:\n{existing}"
    )


def parse_reconciliation(text: str, similar: Sequence[SimilarMemory]) -> Reconciliation | None:
    """Read the model's reply. Returns None when it does not fit the expected shape.

    The numbers in "replace" count from 1 and must point at memories in `similar`.
    """
    try:
        body = json.loads(strip_code_fence(text))
    except ValueError:
        return None
    if not isinstance(body, dict):
        return None

    decision = body.get("decision")
    if decision == "keep":
        return KEEP
    if decision == "skip":
        return SKIP
    if decision != "replace":
        return None

    numbers = body.get("replace")
    if not isinstance(numbers, list) or not numbers:
        return None
    ids: list[uuid.UUID] = []
    for number in numbers:
        if isinstance(number, bool) or not isinstance(number, int):
            return None
        if not 1 <= number <= len(similar):
            return None
        memory_id = similar[number - 1].id
        if memory_id not in ids:
            ids.append(memory_id)
    return Reconciliation("replace", tuple(ids))


class LanguageModelMemoryReconciler:
    """Asks the chat provider whether to keep, skip or let a new memory replace others.

    Never raises for a provider failure or a reply it cannot read: it keeps the
    new memory instead, so nothing the user said is lost.
    """

    def __init__(self, provider: ChatProvider) -> None:
        self._provider = provider

    async def reconcile(
        self, candidate: MemoryCandidate, similar: Sequence[SimilarMemory], message: str
    ) -> Reconciliation:
        if not similar:
            return KEEP
        request = [
            ChatMessage(role="system", content=SYSTEM_INSTRUCTION),
            ChatMessage(role="user", content=_format_prompt(candidate, similar, message)),
        ]
        try:
            reply = await self._provider.reply(request)
        except ProviderError as error:
            logger.warning("Memory reconciliation request failed (%s)", type(error).__name__)
            return KEEP
        result = parse_reconciliation(reply.content, similar)
        if result is None:
            logger.warning("Memory reconciliation reply could not be read")
            return KEEP
        return result
