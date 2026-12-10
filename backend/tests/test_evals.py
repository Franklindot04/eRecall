import pytest
from fastapi import FastAPI

from app.embeddings import FakeEmbeddingProvider
from app.evals.data import (
    ExpectedMemory,
    ExtractionCase,
    ExtractionData,
    NamedMemory,
    RetrievalData,
    RetrievalQuery,
    Thresholds,
    load_extraction,
    load_reconcile,
    load_retrieval,
    load_thresholds,
)
from app.evals.run import below_threshold, missed_limits, print_progress, print_table
from app.evals.scoring import (
    by_similarity,
    count_matches,
    expected_found,
    first_rank,
    memory_matches,
    ratio,
)
from app.evals.suites import SuiteResult, run_extraction, run_retrieval
from app.memory import FakeMemoryExtractor, MemoryCandidate


def test_a_memory_matches_on_type_and_every_word_ignoring_case() -> None:
    expected = ExpectedMemory(type="fact", must_contain=["Porto", "lives"])

    assert memory_matches(expected, MemoryCandidate("fact", "The user LIVES in porto.", 0.9))
    assert not memory_matches(expected, MemoryCandidate("goal", "The user lives in Porto.", 0.9))
    assert not memory_matches(expected, MemoryCandidate("fact", "The user likes Porto.", 0.9))


def test_each_found_memory_matches_one_expected_memory_at_most() -> None:
    expected = [
        ExpectedMemory(type="preference", must_contain=["tea"]),
        ExpectedMemory(type="preference", must_contain=["tea"]),
    ]
    found = [MemoryCandidate("preference", "The user likes green tea.", 0.8)]

    assert count_matches(expected, found) == 1


def test_ratio_and_rank() -> None:
    assert ratio(1, 4) == 0.25
    assert ratio(0, 0) == 1.0
    assert ratio(0, 0, empty=0.0) == 0.0
    assert first_rank(["a", "b", "c"], ["c", "b"]) == 2
    assert first_rank(["a"], ["b"]) is None


def test_scores_outside_their_limits_are_reported() -> None:
    thresholds = Thresholds(minimum={"a": 0.5, "b": 0.5}, maximum={"c": 0.1})
    scores = {"a": 0.4, "b": 0.5, "c": 0.2}

    assert below_threshold(scores, thresholds) == ["a", "c"]
    assert below_threshold({"a": 0.9, "c": 0.0}, thresholds) == []


def _unique(names: list[str]) -> bool:
    return len(names) == len(set(names))


def test_the_data_files_hold_enough_cases() -> None:
    extraction = load_extraction()
    retrieval = load_retrieval()
    reconcile = load_reconcile()

    assert len(extraction.cases) >= 20
    assert sum(1 for case in extraction.cases if not case.expected) >= 6
    assert _unique([case.name for case in extraction.cases])

    assert len(retrieval.memories) >= 15
    assert len(retrieval.queries) >= 12
    assert sum(1 for query in retrieval.queries if not query.expected) >= 3
    assert _unique([memory.name for memory in retrieval.memories])
    assert _unique([query.name for query in retrieval.queries])

    assert len(reconcile.cases) >= 12
    assert _unique([case.name for case in reconcile.cases])
    assert {case.expected.decision for case in reconcile.cases} == {"keep", "skip", "replace"}


def test_every_score_has_a_limit() -> None:
    thresholds = load_thresholds()
    names = set(thresholds.minimum) | set(thresholds.maximum)

    assert names == {
        "extraction.precision",
        "extraction.recall",
        "retrieval.hit_rate_at_5",
        "retrieval.mrr",
        "retrieval.precision",
        "retrieval.false_hit_rate",
        "reconcile.accuracy",
    }


async def test_each_case_reports_its_progress() -> None:
    data = ExtractionData(
        cases=[
            ExtractionCase(name="one", message="I like tea.", expected=[]),
            ExtractionCase(name="two", message="Hello.", expected=[]),
        ]
    )
    calls: list[tuple[str, int, int]] = []

    await run_extraction(FakeMemoryExtractor(), data, lambda *call: calls.append(call))

    assert calls == [("extraction", 1, 2), ("extraction", 2, 2)]


def test_progress_lines_go_to_standard_error(capsys: pytest.CaptureFixture[str]) -> None:
    print_progress("extraction", 7, 26)

    captured = capsys.readouterr()
    assert captured.err == "extraction 7/26\n"
    assert captured.out == ""


THRESHOLDS = Thresholds(minimum={"a.high": 0.5, "a.low": 0.5}, maximum={"a.rate": 0.1})
SCORES = {"a.high": 0.9, "a.low": 0.2, "a.rate": 0.0, "a.free": 0.4}


def _rows(provider: str, capsys: pytest.CaptureFixture[str]) -> dict[str, str]:
    print_table({"a": SuiteResult(SCORES, [], [])}, THRESHOLDS, provider)
    lines = capsys.readouterr().out.splitlines()
    return {line.split()[0]: line for line in lines if line.startswith("a.")}


def test_the_result_column_gates_with_the_fake_providers(
    capsys: pytest.CaptureFixture[str],
) -> None:
    rows = _rows("fake", capsys)

    assert rows["a.high"].endswith(" ok")
    assert rows["a.low"].endswith(" below")
    assert rows["a.rate"].endswith(" ok")
    assert rows["a.free"].endswith("0.40")
    assert missed_limits(SCORES, THRESHOLDS, "fake") == ["a.low"]


def test_the_result_column_only_informs_with_other_providers(
    capsys: pytest.CaptureFixture[str],
) -> None:
    rows = _rows("compatible", capsys)

    assert rows["a.high"].endswith(" within")
    assert rows["a.low"].endswith(" outside")
    assert rows["a.rate"].endswith(" within")
    assert not any(row.endswith(" ok") or row.endswith(" below") for row in rows.values())
    assert missed_limits(SCORES, THRESHOLDS, "compatible") == []


def test_precision_counts_found_memories_that_were_expected() -> None:
    assert expected_found(["tea", "coffee", "tea-shop"], ["tea", "tea-shop"]) == 2
    assert expected_found([], ["tea"]) == 0


def test_scores_leave_out_every_reply_memories() -> None:
    retrieved = [("short-answers", None), ("tea", 0.6), ("coffee", 0.3)]

    assert by_similarity(retrieved) == ["tea", "coffee"]
    assert by_similarity([("short-answers", None)]) == []
    assert by_similarity([]) == []


def test_short_answers_is_a_reply_style_memory_in_the_data() -> None:
    assert load_retrieval().reply_style == ["short-answers"]


RETRIEVAL = RetrievalData(
    memories=[
        NamedMemory(name="green-tea", type="preference", content="The user likes green tea."),
        NamedMemory(name="black-tea", type="preference", content="The user likes black tea."),
        NamedMemory(name="short", type="preference", content="The user prefers short answers."),
    ],
    queries=[
        RetrievalQuery(name="green", query="Which green tea?", expected=["green-tea"]),
        RetrievalQuery(name="planets", query="Give me short facts about planets", expected=[]),
    ],
    reply_style=["short"],
)


async def test_retrieval_scores_ignore_every_reply_memories(
    app: FastAPI,
) -> None:
    store, factory, embedder = (
        app.state.vector_store,
        app.state.session_factory,
        FakeEmbeddingProvider(),
    )
    calls: list[tuple[str, int, int]] = []

    result = await run_retrieval(
        factory, embedder, store, RETRIEVAL, 0.15, lambda *call: calls.append(call)
    )
    strict = await run_retrieval(
        factory, embedder, store, RETRIEVAL.model_copy(update={"reply_style": []}), 0.15
    )

    assert result.scores["retrieval.precision"] == 0.5
    assert result.scores["retrieval.hit_rate_at_5"] == 1.0
    assert result.scores["retrieval.false_hit_rate"] == 0.0
    assert strict.scores["retrieval.false_hit_rate"] == 1.0
    assert calls == [("retrieval", 1, 2), ("retrieval", 2, 2)]

    green, planets = result.cases
    assert green["found"][0] == {"name": "short", "every_reply": True}
    assert [f["name"] for f in green["found"][1:]] == ["green-tea", "black-tea"]
    similarities = [f["similarity"] for f in green["found"][1:]]
    assert similarities == sorted(similarities, reverse=True)
    assert all(0.15 <= s <= 1 for s in similarities)
    assert planets["found"] == [{"name": "short", "every_reply": True}]
    assert planets["passed"]

    # Without the flag, "short" is found by similarity and counts as a false hit.
    [_, strict_planets] = strict.cases
    assert "similarity" in strict_planets["found"][0]
