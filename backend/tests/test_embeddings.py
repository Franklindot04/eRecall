import json
import math

import httpx
import pytest
from pydantic import SecretStr

from app.config import ConfigurationError, Settings
from app.embeddings import (
    CompatibleEmbeddingProvider,
    EmbeddingError,
    FakeEmbeddingProvider,
    build_embedding_provider,
)
from app.main import create_app
from app.vectors import EMBEDDING_DIMENSIONS

TEST_KEY = "test-key-not-real"
BASE_URL = "http://127.0.0.1:9999/v1"
DATABASE_URL = "postgresql+asyncpg://erecall@127.0.0.1:5432/erecall_test"


def _cosine(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b, strict=True))


def _vector(seed: float) -> list[float]:
    return [seed] * EMBEDDING_DIMENSIONS


async def test_fake_embeddings_are_deterministic_unit_vectors() -> None:
    provider = FakeEmbeddingProvider()
    texts = ["The user likes green tea.", "", "What drink do I like?"]

    first = await provider.embed(texts)
    second = await FakeEmbeddingProvider().embed(texts)

    assert first == second
    assert len(first) == len(texts)
    for vector in first:
        assert len(vector) == EMBEDDING_DIMENSIONS
        assert math.isclose(math.sqrt(sum(v * v for v in vector)), 1.0)


async def test_fake_embeddings_score_shared_words_higher() -> None:
    query, tea, unrelated = await FakeEmbeddingProvider().embed(
        ["What drink do I like?", "The user likes green tea.", "The user is learning French."]
    )

    assert _cosine(query, tea) > _cosine(query, unrelated)
    assert _cosine(query, tea) >= 0.3
    assert _cosine(tea, tea) == pytest.approx(1.0)


async def test_fake_embeddings_ignore_case() -> None:
    upper, lower = await FakeEmbeddingProvider().embed(["GREEN TEA", "green tea"])

    assert upper == lower


def make_provider(transport: httpx.MockTransport) -> CompatibleEmbeddingProvider:
    return CompatibleEmbeddingProvider(
        base_url=BASE_URL + "/",
        api_key=SecretStr(TEST_KEY),
        model="test-embedding-model",
        timeout_seconds=5,
        transport=transport,
    )


async def test_compatible_embeddings_send_expected_request() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json={
                "data": [
                    {"index": 1, "embedding": _vector(0.2)},
                    {"index": 0, "embedding": _vector(0.1)},
                ]
            },
        )

    vectors = await make_provider(httpx.MockTransport(handler)).embed(["one", "two"])

    assert vectors == [_vector(0.1), _vector(0.2)]
    request = seen[0]
    assert request.method == "POST"
    assert str(request.url) == BASE_URL + "/embeddings"
    assert request.headers["authorization"] == f"Bearer {TEST_KEY}"
    assert json.loads(request.content) == {"model": "test-embedding-model", "input": ["one", "two"]}


async def test_compatible_embeddings_skip_the_call_for_no_texts() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise AssertionError("no request expected")

    assert await make_provider(httpx.MockTransport(handler)).embed([]) == []


@pytest.mark.parametrize(
    ("response", "message"),
    [
        (httpx.Response(401, json={"error": "bad key"}), r"returned an error \(status 401\)"),
        (httpx.Response(500, text="oops"), r"returned an error \(status 500\)"),
        (httpx.Response(200, text="not json"), "could not be read"),
        (httpx.Response(200, json={"data": "nope"}), "could not be read"),
        (httpx.Response(200, json={"data": [{"embedding": ["a"]}]}), "could not be read"),
        (httpx.Response(200, json={"data": []}), "returned 0 vectors for 1 texts"),
        (
            httpx.Response(200, json={"data": [{"index": 0, "embedding": [0.1, 0.2, 0.3]}]}),
            f"3 dimensions; {EMBEDDING_DIMENSIONS} are needed",
        ),
    ],
)
async def test_compatible_embeddings_turn_bad_responses_into_embedding_error(
    response: httpx.Response, message: str
) -> None:
    provider = make_provider(httpx.MockTransport(lambda request: response))

    with pytest.raises(EmbeddingError, match=message) as error:
        await provider.embed(["hello"])

    assert TEST_KEY not in str(error.value)


@pytest.mark.parametrize(
    ("exception", "message"),
    [
        (httpx.ConnectError("connection refused"), "could not be reached"),
        (httpx.ReadTimeout("timed out"), "did not answer in time"),
        (httpx.ConnectTimeout("timed out"), "did not answer in time"),
    ],
)
async def test_compatible_embeddings_turn_network_errors_into_embedding_error(
    exception: Exception, message: str
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise exception

    with pytest.raises(EmbeddingError, match=message) as error:
        await make_provider(httpx.MockTransport(handler)).embed(["hello"])

    assert TEST_KEY not in str(error.value)
    assert error.value.__cause__ is None


def test_compatible_embeddings_repr_hides_key() -> None:
    provider = make_provider(httpx.MockTransport(lambda request: httpx.Response(200)))

    assert TEST_KEY not in repr(provider)


def _settings(**values: object) -> Settings:
    return Settings(_env_file=None, **values)  # type: ignore[call-arg, arg-type]


def test_embedding_provider_follows_the_provider_setting() -> None:
    fake = _settings(llm_provider="fake")
    compatible = _settings(
        llm_provider="compatible",
        llm_base_url=BASE_URL,
        llm_api_key=SecretStr(TEST_KEY),
        llm_model="test-model",
        embedding_model="test-embedding-model",
    )

    assert isinstance(build_embedding_provider(fake), FakeEmbeddingProvider)
    built = build_embedding_provider(compatible)
    assert isinstance(built, CompatibleEmbeddingProvider)
    assert built.model == "test-embedding-model"


def test_startup_fails_when_embedding_model_is_missing() -> None:
    settings = _settings(
        database_url=DATABASE_URL,
        llm_provider="compatible",
        llm_base_url=BASE_URL,
        llm_api_key=SecretStr(TEST_KEY),
        llm_model="test-model",
    )

    with pytest.raises(ConfigurationError) as error:
        create_app(settings)

    assert str(error.value) == (
        'ERECALL_LLM_PROVIDER is "compatible" but these settings are missing: '
        "ERECALL_EMBEDDING_MODEL. Add them to backend/.env or the environment."
    )
    assert TEST_KEY not in str(error.value)
