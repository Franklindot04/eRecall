"""Run the three evaluation suites and score each case.

Retrieval and reconcile store their memories under a temporary user in the
test database and delete that user afterwards, which removes its
conversations, messages, memories and vectors through the database cascades.
"""

import uuid
from collections.abc import AsyncIterator, Callable, Sequence
from contextlib import asynccontextmanager
from dataclasses import asdict, dataclass, field
from typing import Any

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.db.models import Conversation, Memory, Message, User
from app.embeddings import EmbeddingProvider
from app.evals.data import ExtractionData, NamedMemory, ReconcileData, RetrievalData
from app.evals.scoring import by_similarity, count_matches, expected_found, first_rank, ratio
from app.memory import (
    MemoryCandidate,
    MemoryExtractor,
    MemoryReconciler,
    index_memories,
    retrieve_scored_memories,
)
from app.memory.retrieval import DEFAULT_EVERY_REPLY_LIMIT
from app.memory.service import is_exact_duplicate, reconcile_candidate
from app.providers import ChatMessage
from app.vectors import VectorStore

RETRIEVAL_K = 5
TEMPORARY_USER_NAME = "Evaluation run"
SOURCE_TEXT = "Evaluation source message."
CANDIDATE_CONFIDENCE = 0.9

Progress = Callable[[str, int, int], None]
"""Called after each case with the suite name, the cases done and the total."""


def no_progress(suite: str, done: int, total: int) -> None:
    """A Progress that reports nothing."""


@dataclass
class SuiteResult:
    """Scores for one suite, names of the cases that did not pass, and per-case details."""

    scores: dict[str, float]
    failed: list[str]
    cases: list[dict[str, Any]] = field(default_factory=list)


@asynccontextmanager
async def temporary_user(
    session_factory: async_sessionmaker[AsyncSession],
) -> AsyncIterator[uuid.UUID]:
    """Create a user for one run and delete it, with everything it owns, afterwards."""
    async with session_factory() as session:
        user = User(display_name=TEMPORARY_USER_NAME)
        session.add(user)
        await session.commit()
        user_id = user.id
    try:
        yield user_id
    finally:
        async with session_factory() as session:
            await session.execute(delete(User).where(User.id == user_id))
            await session.commit()


async def _store_memories(
    session_factory: async_sessionmaker[AsyncSession],
    embedder: EmbeddingProvider,
    store: VectorStore,
    user_id: uuid.UUID,
    memories: Sequence[NamedMemory],
    every_reply: Sequence[str] = (),
) -> tuple[uuid.UUID, dict[uuid.UUID, str]]:
    """Store the memories under one source message and index them.

    Memories named in every_reply are stored with applies_to_every_reply true.

    Returns the message id and a map from memory id to the memory's name.
    """
    async with session_factory() as session:
        conversation = Conversation(user_id=user_id)
        message = Message(conversation=conversation, role="user", content=SOURCE_TEXT)
        rows = [
            Memory(
                user_id=user_id,
                source_message=message,
                type=memory.type,
                content=memory.content,
                confidence=CANDIDATE_CONFIDENCE,
                applies_to_every_reply=memory.name in every_reply,
            )
            for memory in memories
        ]
        session.add_all([conversation, message, *rows])
        await session.commit()
        await index_memories(rows, embedder, store)
        names = {row.id: memory.name for row, memory in zip(rows, memories, strict=True)}
        return message.id, names


async def run_extraction(
    extractor: MemoryExtractor, data: ExtractionData, progress: Progress = no_progress
) -> SuiteResult:
    """Precision and recall of the extractor over every case."""
    matched_total = found_total = expected_total = 0
    cases: list[dict[str, Any]] = []
    failed: list[str] = []
    for number, case in enumerate(data.cases, start=1):
        recent = [ChatMessage(role=m.role, content=m.content) for m in case.recent]
        error: str | None = None
        try:
            found: list[MemoryCandidate] = await extractor.extract(case.message, recent)
        except Exception as caught:
            found, error = [], type(caught).__name__
        matched = count_matches(case.expected, found)
        matched_total += matched
        found_total += len(found)
        expected_total += len(case.expected)
        passed = matched == len(case.expected) == len(found)
        if not passed:
            failed.append(case.name)
        cases.append(
            {
                "name": case.name,
                "passed": passed,
                "expected": [e.model_dump() for e in case.expected],
                "found": [asdict(c) for c in found],
                "matched": matched,
                "error": error,
            }
        )
        progress("extraction", number, len(data.cases))
    scores = {
        "extraction.precision": ratio(matched_total, found_total),
        "extraction.recall": ratio(matched_total, expected_total),
    }
    return SuiteResult(scores, failed, cases)


async def run_retrieval(
    session_factory: async_sessionmaker[AsyncSession],
    embedder: EmbeddingProvider,
    store: VectorStore,
    data: RetrievalData,
    min_similarity: float,
    progress: Progress = no_progress,
    every_reply_limit: int = DEFAULT_EVERY_REPLY_LIMIT,
) -> SuiteResult:
    """Hit rate at 5, mean reciprocal rank and precision over the queries that
    should find something, and the false hit rate over the queries that should
    find nothing.

    The reply_style memories are stored with applies_to_every_reply true, so
    they come with every query, as in the chat. All four scores look only at
    the memories found by similarity: precision is the share of those that were
    expected, and a query that should find nothing passes when similarity finds
    nothing. Each found memory is reported with its similarity, or with
    every_reply true.
    """
    hits = reciprocal = false_hits = 0.0
    answerable = empty = found_for_answerable = expected_hits = 0
    cases: list[dict[str, Any]] = []
    failed: list[str] = []
    async with temporary_user(session_factory) as user_id:
        _, names = await _store_memories(
            session_factory, embedder, store, user_id, data.memories, data.reply_style
        )
        for number, query in enumerate(data.queries, start=1):
            async with session_factory() as session:
                scored = await retrieve_scored_memories(
                    session,
                    embedder,
                    store,
                    user_id,
                    query.query,
                    limit=RETRIEVAL_K,
                    min_similarity=min_similarity,
                    every_reply_limit=every_reply_limit,
                )
            retrieved = [
                (names[item.memory.id], item.similarity)
                for item in scored
                if item.memory.id in names
            ]
            found = by_similarity(retrieved)
            if query.expected:
                answerable += 1
                found_for_answerable += len(found)
                expected_hits += expected_found(found, query.expected)
                rank = first_rank(found, query.expected)
                passed = rank is not None
                hits += 1 if passed else 0
                reciprocal += 1 / rank if rank else 0
            else:
                empty += 1
                rank = None
                passed = not found
                false_hits += 0 if passed else 1
            if not passed:
                failed.append(query.name)
            cases.append(
                {
                    "name": query.name,
                    "passed": passed,
                    "expected": query.expected,
                    "found": [
                        {"name": name, "every_reply": True}
                        if similarity is None
                        else {"name": name, "similarity": round(similarity, 4)}
                        for name, similarity in retrieved
                    ],
                    "rank": rank,
                }
            )
            progress("retrieval", number, len(data.queries))
    scores = {
        "retrieval.hit_rate_at_5": ratio(hits, answerable),
        "retrieval.mrr": ratio(reciprocal, answerable),
        "retrieval.precision": ratio(expected_hits, found_for_answerable),
        "retrieval.false_hit_rate": ratio(false_hits, empty, empty=0.0),
    }
    return SuiteResult(scores, failed, cases)


async def run_reconcile(
    session_factory: async_sessionmaker[AsyncSession],
    embedder: EmbeddingProvider,
    store: VectorStore,
    reconciler: MemoryReconciler,
    data: ReconcileData,
    min_similarity: float,
    progress: Progress = no_progress,
) -> SuiteResult:
    """Accuracy of the decision, and of the memories replaced, over every case.

    Each case goes through the same steps as a new memory in the app: the
    exact-text check, then embedding, the similarity search and the reconciler.
    """
    correct = 0
    cases: list[dict[str, Any]] = []
    failed: list[str] = []
    for number, case in enumerate(data.cases, start=1):
        async with temporary_user(session_factory) as user_id:
            message_id, names = await _store_memories(
                session_factory, embedder, store, user_id, case.existing
            )
            existing = {memory.content.strip().lower() for memory in case.existing}
            candidate = MemoryCandidate(
                case.candidate.type, case.candidate.content, CANDIDATE_CONFIDENCE
            )
            if is_exact_duplicate(candidate.content, existing):
                decision, replaced = "skip", []
            else:
                async with session_factory() as session:
                    result, _ = await reconcile_candidate(
                        session,
                        message_id,
                        user_id,
                        candidate,
                        case.message,
                        embedder,
                        store,
                        reconciler,
                        min_similarity,
                    )
                decision = result.decision
                replaced = sorted(names[i] for i in result.replace if i in names)
        passed = decision == case.expected.decision and replaced == sorted(case.expected.replace)
        correct += 1 if passed else 0
        if not passed:
            failed.append(case.name)
        cases.append(
            {
                "name": case.name,
                "passed": passed,
                "expected": case.expected.model_dump(),
                "decision": decision,
                "replace": replaced,
            }
        )
        progress("reconcile", number, len(data.cases))
    scores = {"reconcile.accuracy": ratio(correct, len(data.cases))}
    return SuiteResult(scores, failed, cases)
