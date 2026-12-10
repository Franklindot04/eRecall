"""Memory extraction, reconciliation, indexing and retrieval."""

from app.config import Settings
from app.memory.base import MemoryCandidate, MemoryExtractor, MemoryKind
from app.memory.fake import FakeMemoryExtractor
from app.memory.indexing import index_memories
from app.memory.language_model import LanguageModelMemoryExtractor, parse_memories
from app.memory.reconcile import (
    FakeMemoryReconciler,
    LanguageModelMemoryReconciler,
    MemoryReconciler,
    Reconciliation,
    SimilarMemory,
    parse_reconciliation,
)
from app.memory.retrieval import (
    MEMORY_INSTRUCTION,
    RetrievedMemory,
    memory_system_message,
    retrieve_memories,
    retrieve_scored_memories,
)
from app.memory.service import extract_memories_for_message
from app.providers import ChatProvider


def build_memory_extractor(settings: Settings, provider: ChatProvider) -> MemoryExtractor | None:
    """Return the extractor for the chosen provider, or None when extraction is off."""
    if not settings.memory_extraction_enabled:
        return None
    if settings.llm_provider == "fake":
        return FakeMemoryExtractor()
    return LanguageModelMemoryExtractor(provider)


def build_memory_reconciler(settings: Settings, provider: ChatProvider) -> MemoryReconciler:
    """Return the reconciler for the chosen provider, the same way as the extractor."""
    if settings.llm_provider == "fake":
        return FakeMemoryReconciler()
    return LanguageModelMemoryReconciler(provider)


__all__ = [
    "MEMORY_INSTRUCTION",
    "FakeMemoryExtractor",
    "FakeMemoryReconciler",
    "LanguageModelMemoryExtractor",
    "LanguageModelMemoryReconciler",
    "MemoryCandidate",
    "MemoryExtractor",
    "MemoryKind",
    "MemoryReconciler",
    "Reconciliation",
    "RetrievedMemory",
    "SimilarMemory",
    "build_memory_extractor",
    "build_memory_reconciler",
    "extract_memories_for_message",
    "index_memories",
    "memory_system_message",
    "parse_memories",
    "parse_reconciliation",
    "retrieve_memories",
    "retrieve_scored_memories",
]
