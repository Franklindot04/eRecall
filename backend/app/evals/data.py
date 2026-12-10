"""Read and check the evaluation data files in backend/evals/."""

from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.config import BACKEND_DIR
from app.memory import MemoryKind

EVALS_DIR = BACKEND_DIR / "evals"

Decision = Literal["keep", "skip", "replace"]


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class RecentMessage(_Model):
    role: Literal["user", "assistant"]
    content: str


class ExpectedMemory(_Model):
    type: MemoryKind
    must_contain: list[str] = Field(min_length=1)


class ExtractionCase(_Model):
    name: str
    message: str
    recent: list[RecentMessage] = []
    expected: list[ExpectedMemory]


class ExtractionData(_Model):
    description: str = ""
    cases: list[ExtractionCase]


class NamedMemory(_Model):
    name: str
    type: MemoryKind
    content: str


class RetrievalQuery(_Model):
    name: str
    query: str
    expected: list[str]


class RetrievalData(_Model):
    description: str = ""
    memories: list[NamedMemory]
    queries: list[RetrievalQuery]
    # Memories about how to reply, relevant to any question. They are stored
    # with applies_to_every_reply true and left out of the scores.
    reply_style: list[str] = []

    @model_validator(mode="after")
    def known_names(self) -> RetrievalData:
        names = {memory.name for memory in self.memories}
        unknown_style = set(self.reply_style) - names
        if unknown_style:
            raise ValueError(f"reply_style names unknown memories: {sorted(unknown_style)}")
        for query in self.queries:
            unknown = set(query.expected) - names
            if unknown:
                raise ValueError(f"Query {query.name} expects unknown memories: {sorted(unknown)}")
        return self


class Candidate(_Model):
    type: MemoryKind
    content: str


class ExpectedDecision(_Model):
    decision: Decision
    replace: list[str] = []


class ReconcileCase(_Model):
    name: str
    existing: list[NamedMemory]
    message: str
    candidate: Candidate
    expected: ExpectedDecision

    @model_validator(mode="after")
    def known_names(self) -> ReconcileCase:
        unknown = set(self.expected.replace) - {memory.name for memory in self.existing}
        if unknown:
            raise ValueError(f"Case {self.name} replaces unknown memories: {sorted(unknown)}")
        return self


class ReconcileData(_Model):
    description: str = ""
    cases: list[ReconcileCase]


class Thresholds(_Model):
    description: str = ""
    minimum: dict[str, float] = {}
    maximum: dict[str, float] = {}


def _read[T: BaseModel](model: type[T], name: str, folder: Path) -> T:
    return model.model_validate_json((folder / name).read_text(encoding="utf-8"))


def load_extraction(folder: Path = EVALS_DIR) -> ExtractionData:
    return _read(ExtractionData, "extraction.json", folder)


def load_retrieval(folder: Path = EVALS_DIR) -> RetrievalData:
    return _read(RetrievalData, "retrieval.json", folder)


def load_reconcile(folder: Path = EVALS_DIR) -> ReconcileData:
    return _read(ReconcileData, "reconcile.json", folder)


def load_thresholds(folder: Path = EVALS_DIR) -> Thresholds:
    return _read(Thresholds, "thresholds.json", folder)
