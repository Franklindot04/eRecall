import json

import httpx
import pytest
from pydantic import SecretStr

from app.config import ConfigurationError, Settings
from app.main import create_app
from app.providers import (
    ChatMessage,
    CompatibleChatProvider,
    FakeChatProvider,
    ProviderError,
    build_provider,
)

TEST_KEY = "test-key-not-real"
BASE_URL = "http://127.0.0.1:9999/v1"
HISTORY = [
    ChatMessage(role="user", content="Hi"),
    ChatMessage(role="assistant", content="Hello"),
    ChatMessage(role="user", content="What is 2 + 2?"),
]


def make_provider(handler: httpx.MockTransport) -> CompatibleChatProvider:
    return CompatibleChatProvider(
        base_url=BASE_URL + "/",
        api_key=SecretStr(TEST_KEY),
        model="test-model",
        timeout_seconds=5,
        transport=handler,
    )


async def test_fake_provider_echoes_last_user_message() -> None:
    reply = await FakeChatProvider().reply(HISTORY)

    assert reply.content == "You said: What is 2 + 2?"
    assert reply.model == "fake-echo"


async def test_compatible_provider_sends_expected_request() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json={
                "model": "test-model-2",
                "choices": [{"message": {"role": "assistant", "content": "4"}}],
            },
        )

    reply = await make_provider(httpx.MockTransport(handler)).reply(HISTORY)

    assert reply.content == "4"
    assert reply.model == "test-model-2"
    request = seen[0]
    assert request.method == "POST"
    assert str(request.url) == BASE_URL + "/chat/completions"
    assert request.headers["authorization"] == f"Bearer {TEST_KEY}"
    assert json.loads(request.content) == {
        "model": "test-model",
        "messages": [
            {"role": "user", "content": "Hi"},
            {"role": "assistant", "content": "Hello"},
            {"role": "user", "content": "What is 2 + 2?"},
        ],
    }


async def test_compatible_provider_falls_back_to_configured_model_name() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}]})

    reply = await make_provider(httpx.MockTransport(handler)).reply(HISTORY)

    assert reply.model == "test-model"


@pytest.mark.parametrize(
    ("response", "message"),
    [
        (httpx.Response(401, json={"error": "bad key"}), r"returned an error \(status 401\)"),
        (httpx.Response(500, text="oops"), r"returned an error \(status 500\)"),
        (httpx.Response(200, text="not json"), "could not be read"),
        (httpx.Response(200, json={"choices": []}), "could not be read"),
        (httpx.Response(200, json={"choices": [{"message": {"content": ""}}]}), "empty reply"),
    ],
)
async def test_compatible_provider_turns_bad_responses_into_provider_error(
    response: httpx.Response, message: str
) -> None:
    provider = make_provider(httpx.MockTransport(lambda request: response))

    with pytest.raises(ProviderError, match=message) as error:
        await provider.reply(HISTORY)

    assert TEST_KEY not in str(error.value)


@pytest.mark.parametrize(
    ("exception", "message"),
    [
        (httpx.ConnectError("connection refused"), "could not be reached"),
        (httpx.ReadTimeout("timed out"), "did not answer in time"),
    ],
)
async def test_compatible_provider_turns_network_errors_into_provider_error(
    exception: Exception, message: str
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise exception

    with pytest.raises(ProviderError, match=message) as error:
        await make_provider(httpx.MockTransport(handler)).reply(HISTORY)

    assert TEST_KEY not in str(error.value)
    assert error.value.__cause__ is None


def test_compatible_provider_repr_hides_key() -> None:
    provider = make_provider(httpx.MockTransport(lambda request: httpx.Response(200)))

    assert TEST_KEY not in repr(provider)


@pytest.fixture
def clean_env(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    """Remove backend variables from the environment so each test sets its own."""
    for name in (
        "ERECALL_DATABASE_URL",
        "ERECALL_LLM_PROVIDER",
        "ERECALL_LLM_BASE_URL",
        "ERECALL_LLM_API_KEY",
        "ERECALL_LLM_MODEL",
    ):
        monkeypatch.delenv(name, raising=False)
    return monkeypatch


def test_build_provider_defaults_to_fake(clean_env: pytest.MonkeyPatch) -> None:
    settings = Settings(_env_file=None)  # type: ignore[call-arg]

    assert settings.llm_provider == "fake"
    assert isinstance(build_provider(settings), FakeChatProvider)


def test_build_provider_returns_compatible_when_configured(clean_env: pytest.MonkeyPatch) -> None:
    settings = Settings(
        _env_file=None,  # type: ignore[call-arg]
        llm_provider="compatible",
        llm_base_url=BASE_URL,
        llm_api_key=SecretStr(TEST_KEY),
        llm_model="test-model",
    )

    assert isinstance(build_provider(settings), CompatibleChatProvider)


@pytest.mark.parametrize(
    "missing", ["ERECALL_LLM_BASE_URL", "ERECALL_LLM_API_KEY", "ERECALL_LLM_MODEL"]
)
def test_startup_fails_when_compatible_setting_is_missing(
    clean_env: pytest.MonkeyPatch, missing: str
) -> None:
    for name, value in {
        "ERECALL_DATABASE_URL": "postgresql+asyncpg://erecall@127.0.0.1:5432/erecall_test",
        "ERECALL_LLM_PROVIDER": "compatible",
        "ERECALL_LLM_BASE_URL": BASE_URL,
        "ERECALL_LLM_API_KEY": TEST_KEY,
        "ERECALL_LLM_MODEL": "test-model",
    }.items():
        clean_env.setenv(name, value)
    clean_env.delenv(missing)
    settings = Settings(_env_file=None)  # type: ignore[call-arg]

    with pytest.raises(ConfigurationError) as error:
        create_app(settings)

    assert str(error.value) == (
        f'ERECALL_LLM_PROVIDER is "compatible" but these settings are missing: {missing}.'
        " Add them to backend/.env or the environment."
    )
    assert TEST_KEY not in str(error.value)


def test_startup_fails_without_database_url(clean_env: pytest.MonkeyPatch) -> None:
    settings = Settings(_env_file=None)  # type: ignore[call-arg]

    with pytest.raises(ConfigurationError, match="ERECALL_DATABASE_URL is not set"):
        create_app(settings)
