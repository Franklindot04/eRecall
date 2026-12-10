"""Measure memory extraction, retrieval and reconciliation on made-up data.

Run from backend/:

    uv run python -m app.evals.run --suite all
    uv run python -m app.evals.run --suite extraction --report evals/reports/extraction.json

It uses the providers chosen by ERECALL_LLM_PROVIDER. Retrieval and reconcile
use the database in ERECALL_TEST_DATABASE_URL, with a temporary user whose rows
are removed at the end. It prints case names and scores only. With the fake
providers, it exits with code 1 when a score misses its limit in
evals/thresholds.json.
"""

import argparse
import asyncio
import json
import logging
import sys
from pathlib import Path
from typing import Any

from alembic import command
from alembic.config import Config

from app.config import BACKEND_DIR, Settings, get_settings
from app.db.session import create_engine, create_session_factory
from app.embeddings import build_embedding_provider
from app.evals.data import (
    Thresholds,
    load_extraction,
    load_reconcile,
    load_retrieval,
    load_thresholds,
)
from app.evals.suites import (
    Progress,
    SuiteResult,
    no_progress,
    run_extraction,
    run_reconcile,
    run_retrieval,
)
from app.memory import FakeMemoryExtractor, LanguageModelMemoryExtractor, build_memory_reconciler
from app.memory.base import MemoryExtractor
from app.observability import setup_logging
from app.providers import build_provider
from app.vectors import build_vector_store

SUITES = ("extraction", "retrieval", "reconcile")
EXIT_BELOW_THRESHOLD = 1
EXIT_SETUP_PROBLEM = 2


def _migrate(database_url: str) -> None:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.attributes["database_url"] = database_url
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


def _extractor(settings: Settings) -> MemoryExtractor:
    if settings.llm_provider == "fake":
        return FakeMemoryExtractor()
    return LanguageModelMemoryExtractor(build_provider(settings))


def print_progress(suite: str, done: int, total: int) -> None:
    """Write one short line per case to standard error, such as "extraction 7/26"."""
    print(f"{suite} {done}/{total}", file=sys.stderr, flush=True)


async def run_suites(
    settings: Settings, suites: list[str], progress: Progress = no_progress
) -> dict[str, SuiteResult]:
    """Run the chosen suites and return their results by suite name."""
    results: dict[str, SuiteResult] = {}
    if "extraction" in suites:
        results["extraction"] = await run_extraction(
            _extractor(settings), load_extraction(), progress
        )

    needs_database = [name for name in suites if name != "extraction"]
    if not needs_database:
        return results

    assert settings.test_database_url is not None
    engine = create_engine(settings.test_database_url)
    try:
        session_factory = create_session_factory(engine)
        store = build_vector_store(settings, session_factory)
        embedder = build_embedding_provider(settings)
        if "retrieval" in suites:
            results["retrieval"] = await run_retrieval(
                session_factory,
                embedder,
                store,
                load_retrieval(),
                settings.retrieval_min_similarity,
                progress,
                settings.every_reply_limit,
            )
        if "reconcile" in suites:
            reconciler = build_memory_reconciler(settings, build_provider(settings))
            results["reconcile"] = await run_reconcile(
                session_factory,
                embedder,
                store,
                reconciler,
                load_reconcile(),
                settings.memory_reconcile_min_similarity,
                progress,
            )
    finally:
        await engine.dispose()
    return results


def outside_limit(name: str, value: float, thresholds: Thresholds) -> bool:
    """True when the score is below its minimum or above its maximum."""
    if name in thresholds.minimum and value < thresholds.minimum[name]:
        return True
    return name in thresholds.maximum and value > thresholds.maximum[name]


def below_threshold(scores: dict[str, float], thresholds: Thresholds) -> list[str]:
    """Names of the scores that miss their minimum or go over their maximum."""
    return [name for name, value in scores.items() if outside_limit(name, value, thresholds)]


def missed_limits(scores: dict[str, float], thresholds: Thresholds, provider: str) -> list[str]:
    """The limits that fail the run: only with the fake providers. Any other
    provider never fails on them, so the exit code stays 0."""
    return below_threshold(scores, thresholds) if provider == "fake" else []


def result_label(name: str, value: float, thresholds: Thresholds, provider: str) -> str:
    """The Result column for one score.

    With the fake providers the limit is a gate: "ok" or "below". With any other
    provider it is shown for information only: "within" or "outside".
    """
    if name not in thresholds.minimum and name not in thresholds.maximum:
        return ""
    outside = outside_limit(name, value, thresholds)
    if provider == "fake":
        return "below" if outside else "ok"
    return "outside" if outside else "within"


def _limit(name: str, thresholds: Thresholds) -> str:
    if name in thresholds.minimum:
        return f">= {thresholds.minimum[name]:.2f}"
    if name in thresholds.maximum:
        return f"<= {thresholds.maximum[name]:.2f}"
    return ""


def print_table(results: dict[str, SuiteResult], thresholds: Thresholds, provider: str) -> None:
    """Print the scores, the fake-provider limits and the names of cases that did not pass."""
    print(f"Provider: {provider}")
    print(f"{'Score':<28} {'Value':>6}  {'Limit (fake)':<13} Result")
    for result in results.values():
        for name, value in result.scores.items():
            limit = _limit(name, thresholds)
            outcome = result_label(name, value, thresholds, provider)
            print(f"{name:<28} {value:>6.2f}  {limit:<13} {outcome}".rstrip())
    for suite, result in results.items():
        cases = len(result.cases)
        print(f"{suite}: {cases - len(result.failed)} of {cases} cases passed")
        if result.failed:
            print("  did not pass: " + ", ".join(result.failed))


def write_report(
    path: Path, results: dict[str, SuiteResult], provider: str, missed: list[str]
) -> None:
    report: dict[str, Any] = {
        "provider": provider,
        "below_threshold": missed,
        "suites": {
            name: {"scores": result.scores, "failed": result.failed, "cases": result.cases}
            for name, result in results.items()
        },
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Measure memory extraction, retrieval and reconciliation on made-up data."
    )
    parser.add_argument("--suite", choices=[*SUITES, "all"], default="all")
    parser.add_argument("--report", type=Path, help="write the per-case results as JSON here")
    args = parser.parse_args()

    setup_logging(logging.WARNING)
    settings = get_settings()
    suites = list(SUITES) if args.suite == "all" else [args.suite]

    if any(name != "extraction" for name in suites):
        if settings.test_database_url is None:
            print(
                "ERECALL_TEST_DATABASE_URL is not set. Add it to backend/.env or the environment."
            )
            sys.exit(EXIT_SETUP_PROBLEM)
        _migrate(settings.test_database_url)

    results = asyncio.run(run_suites(settings, suites, print_progress))
    thresholds = load_thresholds()
    scores = {name: value for r in results.values() for name, value in r.scores.items()}
    missed = missed_limits(scores, thresholds, settings.llm_provider)

    print_table(results, thresholds, settings.llm_provider)
    if args.report is not None:
        write_report(args.report, results, settings.llm_provider, missed)
        print(f"Report written to {args.report}")
    if missed:
        print("Below the limit for the fake providers: " + ", ".join(missed))
        sys.exit(EXIT_BELOW_THRESHOLD)


if __name__ == "__main__":
    main()
