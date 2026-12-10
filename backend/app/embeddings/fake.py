"""An embedding provider that builds vectors from the words in a text, with no network call."""

import hashlib
import math
import re
from collections.abc import Sequence

from app.vectors.base import EMBEDDING_DIMENSIONS

FAKE_EMBEDDING_MODEL = "fake-word-hash"

_WORD = re.compile(r"[a-z0-9]+")

# Words that carry little meaning on their own. "user" is here because every
# stored memory starts with "The user", so it would make all memories look alike.
# fmt: off
_STOP_WORDS = frozenset({
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "do", "does", "for", "from",
    "had", "has", "have", "i", "in", "is", "it", "me", "my", "of", "on", "or", "s", "so",
    "t", "that", "the", "this", "to", "user", "was", "what", "when", "where", "which", "who",
    "why", "with", "you",
})
# fmt: on


def _tokens(text: str) -> list[str]:
    words = []
    for word in _WORD.findall(text.lower()):
        if word in _STOP_WORDS:
            continue
        # Treat "likes" and "like" as the same word.
        if len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
            word = word[:-1]
        words.append(word)
    return words


def _slot(word: str) -> tuple[int, float]:
    digest = hashlib.blake2b(word.encode(), digest_size=8).digest()
    number = int.from_bytes(digest, "big")
    return number % EMBEDDING_DIMENSIONS, 1.0 if (number >> 32) & 1 else -1.0


def fake_embedding(text: str) -> list[float]:
    """Return a unit vector for the text. Texts that share words point the same way."""
    vector = [0.0] * EMBEDDING_DIMENSIONS
    words = _tokens(text)
    if not words:
        vector[0] = 1.0
        return vector
    for word in words:
        index, sign = _slot(word)
        vector[index] += sign
    length = math.sqrt(sum(value * value for value in vector))
    return [value / length for value in vector]


class FakeEmbeddingProvider:
    """Hashes each lower-cased word into one of 1536 slots and scales to length 1.

    Deterministic and offline. Used with the fake chat provider for local work
    and in tests.
    """

    model = FAKE_EMBEDDING_MODEL

    async def embed(self, texts: Sequence[str]) -> list[list[float]]:
        return [fake_embedding(text) for text in texts]
