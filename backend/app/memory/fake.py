"""An extractor that finds memories with fixed text patterns and no network call."""

import re
from collections.abc import Sequence

from app.db.models import MAX_MEMORY_LENGTH
from app.memory.base import MemoryCandidate, MemoryKind
from app.providers import ChatMessage

REMEMBER_CONFIDENCE = 0.9
STOPPED_CONFIDENCE = 0.8

_SENTENCE = re.compile(r"[^.!?\n]+[.!?]*")
_REMEMBER = re.compile(r"^(?:please\s+)?remember\s+that\s+(?P<rest>.+)$", re.IGNORECASE)
_DONT = r"(?:don't|don’t|dont|do not)"
_I_AM = r"(?:i\s+am|i'm|i’m)"

# "I've stopped learning Rust", "I stopped smoking", "I no longer play chess".
_STOPPED = re.compile(
    r"^(?:i(?:'ve|’ve|\s+have)?\s+stopped|i\s+no\s+longer)\s+(?P<verb>[a-z]+)(?P<rest>.*)$",
    re.IGNORECASE,
)
_VOWELS = "aeiou"


def _ing_form(verb: str) -> str:
    """Turn a plain verb into its -ing form: play, playing; live, living; run, running."""
    verb = verb.lower()
    if verb.endswith("ing"):
        return verb
    if verb.endswith("ie"):
        return verb[:-2] + "ying"
    if verb.endswith("e") and not verb.endswith(("ee", "ye", "oe")):
        return verb[:-1] + "ing"
    if (
        len(verb) == 3
        and verb[0] not in _VOWELS
        and verb[1] in _VOWELS
        and verb[2] not in _VOWELS + "wxy"
    ):
        return verb + verb[-1] + "ing"
    return verb + "ing"


# Each rule: pattern, memory type, confidence, and the template for the content.
_Rule = tuple[re.Pattern[str], MemoryKind, float, str]
_RULES: list[_Rule] = [
    (
        re.compile(r"^my\s+name\s+is\s+(?P<rest>.+)$", re.IGNORECASE),
        "fact",
        0.95,
        "The user's name is {rest}.",
    ),
    (
        re.compile(rf"^i\s+{_DONT}\s+like\s+(?P<rest>.+)$", re.IGNORECASE),
        "preference",
        0.8,
        "The user does not like {rest}.",
    ),
    (
        re.compile(r"^i\s+(?P<verb>like|love|prefer)\s+(?P<rest>.+)$", re.IGNORECASE),
        "preference",
        0.8,
        "The user {verb}s {rest}.",
    ),
    (
        re.compile(rf"^{_I_AM}\s+learning\s+(?P<rest>.+)$", re.IGNORECASE),
        "goal",
        0.8,
        "The user is learning {rest}.",
    ),
    (
        re.compile(r"^i\s+want\s+to\s+(?P<rest>.+)$", re.IGNORECASE),
        "goal",
        0.7,
        "The user wants to {rest}.",
    ),
]


def _clean(text: str) -> str:
    return " ".join(text.split()).rstrip(".!").strip()


def _match_stopped(sentence: str) -> MemoryCandidate | None:
    found = _STOPPED.match(sentence)
    if found is None:
        return None
    rest = _clean(found.group("rest"))
    activity = " ".join(part for part in (_ing_form(found.group("verb")), rest) if part)
    return MemoryCandidate("fact", f"The user has stopped {activity}.", STOPPED_CONFIDENCE)


def _match_rules(sentence: str) -> MemoryCandidate | None:
    stopped = _match_stopped(sentence)
    if stopped is not None:
        return stopped
    for pattern, kind, confidence, template in _RULES:
        found = pattern.match(sentence)
        if found is None:
            continue
        rest = _clean(found.group("rest"))
        if not rest:
            return None
        verb = (found.groupdict().get("verb") or "").lower()
        return MemoryCandidate(kind, template.format(rest=rest, verb=verb), confidence)
    return None


def _from_sentence(sentence: str) -> MemoryCandidate | None:
    sentence = _clean(sentence)
    remember = _REMEMBER.match(sentence)
    if remember is None:
        return _match_rules(sentence)

    rest = _clean(remember.group("rest"))
    if not rest:
        return None
    inner = _match_rules(rest)
    if inner is not None:
        return MemoryCandidate(inner.type, inner.content, REMEMBER_CONFIDENCE)
    return MemoryCandidate("fact", f"The user asked to remember: {rest}.", REMEMBER_CONFIDENCE)


class FakeMemoryExtractor:
    """Finds memories in clear first-person sentences such as "I like green tea".

    "I've stopped", "I stopped" and "I no longer" followed by a verb give a fact
    such as "The user has stopped learning Rust."

    Questions are skipped. A message with no matching sentence gives no memories.
    Used with the fake chat provider for local work and in tests.
    """

    async def extract(self, message: str, recent: Sequence[ChatMessage]) -> list[MemoryCandidate]:
        candidates: list[MemoryCandidate] = []
        for found in _SENTENCE.finditer(message):
            sentence = found.group().strip()
            if not sentence or sentence.endswith("?"):
                continue
            candidate = _from_sentence(sentence)
            if (
                candidate is not None
                and len(candidate.content) <= MAX_MEMORY_LENGTH
                and candidate not in candidates
            ):
                candidates.append(candidate)
        return candidates
