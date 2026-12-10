"""Memory extraction: find things worth keeping in user messages and store them."""

from app.config import Settings
from app.memory.base import MemoryCandidate, MemoryExtractor, MemoryKind
from app.memory.fake import FakeMemoryExtractor
from app.memory.language_model import LanguageModelMemoryExtractor, parse_memories
from app.memory.service import extract_memories_for_message
from app.providers import ChatProvider


def build_memory_extractor(settings: Settings, provider: ChatProvider) -> MemoryExtractor | None:
    """Return the extractor for the chosen provider, or None when extraction is off."""
    if not settings.memory_extraction_enabled:
        return None
    if settings.llm_provider == "fake":
        return FakeMemoryExtractor()
    return LanguageModelMemoryExtractor(provider)


__all__ = [
    "FakeMemoryExtractor",
    "LanguageModelMemoryExtractor",
    "MemoryCandidate",
    "MemoryExtractor",
    "MemoryKind",
    "build_memory_extractor",
    "extract_memories_for_message",
    "parse_memories",
]
