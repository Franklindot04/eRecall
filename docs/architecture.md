# Architecture

This is the planned shape of eRecall. It sets out each layer's job and where the boundaries sit. Stage 3 adds the first working path through it: the chat page, the conversation API, stored conversations and messages, and a chat provider. Stage 4 adds the first part of the memory system: memories are extracted from user messages and stored as records. Retrieval, review in the client and upkeep come in later stages.

## System shape

```text
Client / Frontend
        |
API / Application Layer
        |
Core Services
        |
Memory System
        |
Persistence / Retrieval Infrastructure
        |
External Providers
```

The reasons for this layout are in [ADR 0003](adr/0003-adopt-layered-memory-first-architecture.md).

## Layers

### 1. Client / Frontend

The client is where the user chats, reviews stored memories, and corrects or deletes them. It does not extract or retrieve memories itself.

Stack: Next.js, TypeScript and Tailwind CSS. The home page is the chat. All API calls go through `frontend/src/lib/api.ts`.

### 2. API / Application Layer

The API is the entry point for the client. It validates requests, checks authentication and authorization, shapes responses and calls into core services.

Stack: Python, FastAPI and Pydantic. The conversation routes are in `backend/app/conversations.py`, the memory routes in `backend/app/memories.py`, and the request and response models in `backend/app/schemas.py`.

### 3. Core Services

Core services run the main workflows. They talk to providers and storage through interfaces, not through vendor SDKs or database drivers directly.

Planned services:

1. Conversation handling. In Stage 3 this is a single flow in the conversation routes: store the user message, send the history to the chat provider, store the reply.
2. Memory extraction. In Stage 4 this runs in `backend/app/memory/` as a background task after each reply. See the memory system below.
3. Memory retrieval.
4. Memory upkeep.
5. User memory controls.
6. Evaluation.

### 4. Memory System

The memory system stores memories as explicit records in the `memories` table. Each record has:

1. A type: `fact`, `preference`, `event` or `goal`.
2. The content: one short sentence about the user, up to 500 characters.
3. A confidence value from 0 to 1.
4. A lifecycle state: `active` or `archived`.
5. The user it belongs to and the user message it came from. The conversation is found through that message.
6. Created and updated timestamps.

Deleting a user, a conversation or a message deletes the memories that came from it, through cascading foreign keys.

What exists now, in `backend/app/memory/`:

1. A `MemoryExtractor` protocol. It takes the new user message and the recent conversation and returns memory candidates.
2. `FakeMemoryExtractor`, which matches fixed first-person patterns such as "my name is" or "I like" with no network call. It is used with the fake chat provider.
3. `LanguageModelMemoryExtractor`, which sends a system instruction and the message to the chat provider, asks for JSON, and keeps only items that pass validation, at most 5 per message.
4. A service that runs the extractor for one stored user message and saves the candidates. It skips content that matches an active memory of the same user, ignoring case and surrounding spaces. Errors are logged with the message id and error type only.

After `POST /conversations/{id}/messages` stores the reply, extraction for the user message is scheduled as a background task with its own database session. The response does not wait for it. `GET /memories` lists the active memories. See [ADR 0007](adr/0007-store-memories-as-records-linked-to-source-messages.md).

Planned: search by meaning through an embedding interface, retrieval into the conversation, upkeep (merging, expiry, archiving and deletion), and user controls to view, correct, export and remove records.

Memory lives in the project's own data, not only inside prompts or a provider's features.

### 5. Persistence / Retrieval Infrastructure

Stack:

1. PostgreSQL for structured data. In use since Stage 3, through SQLAlchemy with asyncpg, with the schema managed by Alembic. Locally it runs from `compose.yaml`.
2. Qdrant for vector search. Planned.
3. Redis for caching or background jobs, once a workflow needs it. Planned.

These choices should stay portable and cheap to run.

### 6. External Providers

Providers include language models, embedding services, evaluators and telemetry backends. Core services depend on project-owned interfaces, so a provider can be swapped without rewriting memory logic. See [ADR 0005](adr/0005-require-provider-abstractions-for-model-and-embedding-services.md).

The first one is `ChatProvider` in `backend/app/providers/`, with a fake provider for local work and tests and an adapter for services that speak the chat completions format. See [ADR 0006](adr/0006-use-a-chat-completions-compatible-provider-interface.md).

## Cross-cutting concerns

### Security and privacy

Stored memory is sensitive user data. The design keeps clear authorization boundaries, least-privilege credentials, careful logging and real deletion. See [SECURITY.md](../SECURITY.md).

### Observability

Services will emit traces, metrics and structured logs around requests, provider calls, extraction, retrieval, latency, errors and upkeep jobs. The planned stack is OpenTelemetry, Prometheus and Grafana.

### Evaluation

Memory behavior needs repeatable tests. Planned evaluation covers extraction quality, retrieval relevance, stale memories, privacy behavior and regressions when a provider changes.

### Deployment

Hosting is chosen in Stage 8. Portable and reproducible options come before managed services.

## Design rules

1. Keep each layer small enough to understand on its own.
2. Keep client, API, core services, storage and providers apart.
3. Agree on APIs and contracts before building on them.
4. Configure services through environment variables with documented defaults.
5. Keep provider-specific code behind interfaces.
6. Keep domain logic testable without the web framework.
7. Add tracing and metrics at the main boundaries.
8. Give every component the least access it needs.
9. Keep public interfaces backward compatible once they exist.
10. Let users inspect, correct and delete stored memories.
11. Keep local setup reproducible.
12. Add an abstraction only when it makes ownership clearer or removes real duplication.
