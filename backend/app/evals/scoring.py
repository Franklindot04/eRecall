"""Scores for the evaluation suites. Pure functions, with no database or provider."""

from collections.abc import Sequence

from app.evals.data import ExpectedMemory
from app.memory import MemoryCandidate


def memory_matches(expected: ExpectedMemory, found: MemoryCandidate) -> bool:
    """True when the types are the same and every must_contain word is in the content.

    Case is ignored.
    """
    content = found.content.lower()
    return expected.type == found.type and all(
        word.lower() in content for word in expected.must_contain
    )


def count_matches(expected: Sequence[ExpectedMemory], found: Sequence[MemoryCandidate]) -> int:
    """How many expected memories are matched, each by a different found memory."""
    used: set[int] = set()
    matched = 0
    for wanted in expected:
        for index, candidate in enumerate(found):
            if index not in used and memory_matches(wanted, candidate):
                used.add(index)
                matched += 1
                break
    return matched


def ratio(part: float, whole: float, empty: float = 1.0) -> float:
    """part / whole, or `empty` when whole is zero."""
    return part / whole if whole else empty


def by_similarity(retrieved: Sequence[tuple[str, float | None]]) -> list[str]:
    """The names of the memories found by similarity, in order.

    A memory with no similarity was sent because it applies to every reply, so
    it says nothing about how well retrieval matched the query and is left out.
    """
    return [name for name, similarity in retrieved if similarity is not None]


def expected_found(found: Sequence[str], expected: Sequence[str]) -> int:
    """How many of the found names were expected."""
    return sum(1 for name in found if name in expected)


def first_rank(found: Sequence[str], expected: Sequence[str]) -> int | None:
    """The 1-based position of the first expected name in found, or None."""
    for position, name in enumerate(found, start=1):
        if name in expected:
            return position
    return None
