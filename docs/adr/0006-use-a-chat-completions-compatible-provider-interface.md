# ADR 0006: Use a Chat Completions Compatible Provider Interface

## Status

Accepted

## Context

Stage 3 lets a user chat with a language model. [ADR 0005](0005-require-provider-abstractions-for-model-and-embedding-services.md) says core services must depend on project-owned interfaces, not on a vendor SDK. This stage needs a concrete interface and a first real adapter.

Many hosted services and local model servers accept the same request shape: a POST to `/chat/completions` with a model name and a list of messages, answered with a list of choices. One adapter for that shape can reach many of them by changing a base URL, a key and a model name.

Tests must not depend on a network connection, a paid account or a key.

## Decision

1. The backend depends on a `ChatProvider` protocol in `backend/app/providers/`. It has one async method that takes the conversation's messages and returns the reply text and the model name. The API code only uses this protocol.
2. The first real adapter, `CompatibleChatProvider`, speaks the chat completions format over plain HTTP with httpx. It is set up with `ERECALL_LLM_BASE_URL`, `ERECALL_LLM_API_KEY` and `ERECALL_LLM_MODEL`. Its failures become one project exception, `ProviderError`, with a plain message that never holds the key.
3. `FakeChatProvider` answers from the last user message with no network call. It is the default, and the tests use it.
4. `ERECALL_LLM_PROVIDER` chooses between `fake` and `compatible`. If `compatible` is chosen and a setting is missing, the backend refuses to start and names the missing variable.

## Consequences

1. Switching to another service that speaks the same format is a settings change.
2. A service with a different format needs a new adapter that implements `ChatProvider`. The API and storage code do not change.
3. Tests stay offline. The compatible adapter is tested with `httpx.MockTransport`.
4. The protocol is small on purpose. Streaming, token counts and cost are not part of it yet, and will be added when a stage needs them.
5. No vendor SDK is a dependency, so features only offered through an SDK are out of reach until an adapter adds them.
