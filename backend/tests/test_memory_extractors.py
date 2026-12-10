import json
from collections.abc import Sequence

import pytest

from app.memory import FakeMemoryExtractor, LanguageModelMemoryExtractor, MemoryCandidate
from app.memory.language_model import MAX_MEMORIES_PER_MESSAGE, SYSTEM_INSTRUCTION
from app.providers import ChatMessage, ChatReply, ProviderError

RECENT = [
    ChatMessage(role="user", content="Hi"),
    ChatMessage(role="assistant", content="Hello"),
]


@pytest.mark.parametrize(
    ("message", "expected"),
    [
        (
            "Remember that I like green tea",
            [MemoryCandidate("preference", "The user likes green tea.", 0.9)],
        ),
        ("My name is Tobi.", [MemoryCandidate("fact", "The user's name is Tobi.", 0.95)]),
        (
            "I love hiking in the hills!",
            [MemoryCandidate("preference", "The user loves hiking in the hills.", 0.8)],
        ),
        (
            "I prefer short answers.",
            [
                MemoryCandidate(
                    "preference", "The user prefers short answers.", 0.8, every_reply=True
                )
            ],
        ),
        (
            "I don't like coffee.",
            [MemoryCandidate("preference", "The user does not like coffee.", 0.8)],
        ),
        (
            "I'm learning Spanish",
            [MemoryCandidate("goal", "The user is learning Spanish.", 0.8)],
        ),
        (
            "I want to run a marathon.",
            [MemoryCandidate("goal", "The user wants to run a marathon.", 0.7)],
        ),
        (
            "Please remember that my sister lives in Lagos.",
            [MemoryCandidate("fact", "The user asked to remember: my sister lives in Lagos.", 0.9)],
        ),
        (
            "I've stopped learning Rust.",
            [MemoryCandidate("fact", "The user has stopped learning Rust.", 0.8)],
        ),
        ("I stopped smoking", [MemoryCandidate("fact", "The user has stopped smoking.", 0.8)]),
        (
            "I no longer play chess.",
            [MemoryCandidate("fact", "The user has stopped playing chess.", 0.8)],
        ),
        (
            "I've stopped learning Rust. I'm learning Go now.",
            [
                MemoryCandidate("fact", "The user has stopped learning Rust.", 0.8),
                MemoryCandidate("goal", "The user is learning Go now.", 0.8),
            ],
        ),
        (
            "My name is Sam. I am learning Rust. I want to build a game.",
            [
                MemoryCandidate("fact", "The user's name is Sam.", 0.95),
                MemoryCandidate("goal", "The user is learning Rust.", 0.8),
                MemoryCandidate("goal", "The user wants to build a game.", 0.7),
            ],
        ),
    ],
)
async def test_fake_extractor_finds_expected_candidates(
    message: str, expected: list[MemoryCandidate]
) -> None:
    assert await FakeMemoryExtractor().extract(message, RECENT) == expected


@pytest.mark.parametrize(
    "message",
    [
        "What is 2 + 2?",
        "Do I like green tea?",
        "Tell me a joke.",
        "The weather is nice today.",
        "hello",
        "Remember that",
    ],
)
async def test_fake_extractor_finds_nothing(message: str) -> None:
    assert await FakeMemoryExtractor().extract(message, RECENT) == []


class ScriptedProvider:
    """Returns a fixed reply, or raises, and records what it was sent."""

    def __init__(self, content: str | None = None, error: Exception | None = None) -> None:
        self.content = content
        self.error = error
        self.received: list[ChatMessage] = []

    async def reply(self, messages: Sequence[ChatMessage]) -> ChatReply:
        self.received = list(messages)
        if self.error is not None:
            raise self.error
        assert self.content is not None
        return ChatReply(content=self.content, model="scripted")


def _reply(*items: object) -> str:
    return json.dumps({"memories": list(items)})


GREEN_TEA = {"type": "preference", "content": "The user likes green tea.", "confidence": 0.9}


async def test_language_model_extractor_reads_valid_json() -> None:
    provider = ScriptedProvider(
        _reply(
            GREEN_TEA, {"type": "goal", "content": "The user wants to learn Go.", "confidence": 1}
        )
    )

    result = await LanguageModelMemoryExtractor(provider).extract("I like green tea", RECENT)

    assert result == [
        MemoryCandidate("preference", "The user likes green tea.", 0.9),
        MemoryCandidate("goal", "The user wants to learn Go.", 1.0),
    ]
    system, user = provider.received
    assert system == ChatMessage(role="system", content=SYSTEM_INSTRUCTION)
    assert user.role == "user"
    assert "user: Hi\nassistant: Hello" in user.content
    assert user.content.endswith("New user message:\nI like green tea")


@pytest.mark.parametrize(
    "content",
    [
        "```json\n" + _reply(GREEN_TEA) + "\n```",
        "```\n" + _reply(GREEN_TEA) + "\n```",
        "  " + _reply(GREEN_TEA) + "\n",
    ],
)
async def test_language_model_extractor_strips_code_fences(content: str) -> None:
    result = await LanguageModelMemoryExtractor(ScriptedProvider(content)).extract("x", [])

    assert result == [MemoryCandidate("preference", "The user likes green tea.", 0.9)]


@pytest.mark.parametrize(
    "content",
    [
        "not json at all",
        '{"memories": [',
        "[]",
        '{"items": []}',
        '{"memories": "none"}',
        '{"memories": []}',
    ],
)
async def test_language_model_extractor_returns_nothing_for_unreadable_reply(
    content: str,
) -> None:
    assert await LanguageModelMemoryExtractor(ScriptedProvider(content)).extract("x", []) == []


async def test_language_model_extractor_drops_invalid_items() -> None:
    provider = ScriptedProvider(
        _reply(
            GREEN_TEA,
            {"type": "opinion", "content": "The user thinks so.", "confidence": 0.5},
            {"type": "fact", "content": "The user is tall.", "confidence": 1.5},
            {"type": "fact", "content": "The user is short.", "confidence": -0.1},
            {"type": "fact", "content": "The user is kind.", "confidence": "0.8"},
            {"type": "fact", "content": "The user is kind.", "confidence": True},
            {"type": "fact", "content": "   ", "confidence": 0.5},
            {"type": "fact", "content": "x" * 501, "confidence": 0.5},
            {"type": "fact", "confidence": 0.5},
            "a plain string",
            {"type": "event", "content": "The user moved to Accra.", "confidence": 0.7},
        )
    )

    result = await LanguageModelMemoryExtractor(provider).extract("x", [])

    assert result == [
        MemoryCandidate("preference", "The user likes green tea.", 0.9),
        MemoryCandidate("event", "The user moved to Accra.", 0.7),
    ]


async def test_language_model_extractor_caps_items_per_message() -> None:
    items = [
        {"type": "fact", "content": f"The user owns {n} books.", "confidence": 0.6}
        for n in range(1, 10)
    ]

    result = await LanguageModelMemoryExtractor(ScriptedProvider(_reply(*items))).extract("x", [])

    assert len(result) == MAX_MEMORIES_PER_MESSAGE
    assert result[0].content == "The user owns 1 books."


async def test_language_model_extractor_returns_nothing_on_provider_error() -> None:
    provider = ScriptedProvider(error=ProviderError("The provider could not be reached."))

    assert await LanguageModelMemoryExtractor(provider).extract("x", RECENT) == []


def test_extraction_instruction_defines_types_and_the_change_rule() -> None:
    for line in (
        "fact: who the user is and their situation, such as their name, job, where they live",
        "preference: what the user likes, dislikes or prefers.",
        "event: something that happened to the user, or is planned, at a point in time.",
        "goal: something the user is working towards or learning.",
        "When the user says something about them has ended or changed, write the new",
        '"The user has stopped learning Rust."',
        '"The user now lives in Berlin."',
    ):
        assert line in SYSTEM_INSTRUCTION
