# eRecall

eRecall (Enhanced Recall) is a memory-first chat assistant. It keeps useful context from past conversations and lets the user see, correct and delete what it remembers.

## Problem

Most chat assistants only work with the current conversation. Preferences, corrections and long-running goals get lost between sessions, or end up stored inside a provider in a way the user cannot inspect.

eRecall treats memory as its own part of the system. Memories are stored as records the project owns, retrieved when they are relevant, and kept under the user's control.

## Status

Stage 1: Repository foundation is done.

Stage 2: Application skeleton is done.

Stage 3: Conversations is done. It added a local PostgreSQL database, stored conversations and messages, a chat provider interface with a fake provider and a chat completions compatible provider, and a chat page in the frontend.

Stage 4: Memory extraction and storage is done. It pulls facts, preferences, events and goals out of user messages after each reply, stores them as memory records linked to the message they came from, and lists them at `GET /memories`.

Stage 5: Memory retrieval is done. Each stored memory is embedded and its vector kept in PostgreSQL with pgvector, behind a vector store interface. Before each reply, the memories closest in meaning to the new message are sent to the chat provider, and the chat page shows which ones were used.

Stage 6: Memory controls and upkeep is done. A Memories page lists memories by status and lets you edit, archive, restore, delete and export them. Deleting a conversation deletes its memories. New memories that repeat a stored one are skipped, memories that update one archive it, and event memories expire after a set number of days.

Stage 7: Evaluation and observability is in progress. Evaluation suites measure memory extraction, retrieval and reconciliation on made-up data, and CI fails when the fake-provider scores drop. The backend writes JSON log lines and can send traces and metrics with OpenTelemetry to a local Grafana container. Telemetry and logs never hold message or memory text.

The interface was refreshed: a sidebar with search and grouped conversations, a calmer chat view, light and dark themes, and a clearer Memories page.

There is no deployed service yet.

## Planned architecture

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

1. Client: conversations, memory review and user controls.
2. API layer: request validation, authentication boundaries and calls into core services.
3. Core services: conversation handling, memory extraction, retrieval, upkeep and evaluation.
4. Memory system: structured memory records with source, lifecycle state and deletion.
5. Persistence and retrieval: structured storage, vector search (PostgreSQL with pgvector now, behind a vector store interface, with Qdrant planned), and caching or background work when needed.
6. Providers: language models and embedding services behind project-owned interfaces.

See [Architecture](docs/architecture.md) for each layer's job.

## Memory concepts

1. Conversation history: the messages exchanged in a conversation.
2. Extracted memories: facts, preferences or events pulled out of conversations and stored as records.
3. Retrieved context: the memories picked for one conversation turn.
4. Memory upkeep: merging, updating, expiring and deleting records over time.
5. User control: the user can see every stored memory and remove it.

## Technology direction

1. Frontend: Next.js, TypeScript, Tailwind CSS.
2. Backend: Python, FastAPI, Pydantic.
3. Structured storage: PostgreSQL.
4. Vector storage: PostgreSQL with pgvector now, behind a vector store interface. Qdrant is planned as the next store, tracked in issue #13.
5. Caching and background work: Redis, once a workflow needs it.
6. Delivery: Docker and GitHub Actions.
7. Observability: OpenTelemetry, Prometheus and Grafana.
8. Providers: language models and embedding services behind provider interfaces.

The backend, frontend, PostgreSQL with pgvector, Docker (for the local database) and GitHub Actions pieces are set up. The rest are added in the stage that first needs them. See [ADR 0004](docs/adr/0004-document-technology-direction-before-implementation.md) and [ADR 0008](docs/adr/0008-start-with-pgvector-behind-a-vector-store-interface.md).

## Repository layout

```text
.
|-- backend/            FastAPI backend
|-- frontend/           Next.js client application
|-- shared/             Shared contracts and schemas (planned)
|-- tests/              Cross-project and integration tests (planned)
|-- infrastructure/     Database setup files and the local Grafana dashboard; deployment files later
|-- docs/               Architecture, development notes, roadmap and ADRs
|-- .github/            CI workflow, issue and pull request templates
|-- compose.yaml        Local PostgreSQL database with pgvector
|-- CONTRIBUTING.md     How to contribute
|-- SECURITY.md         How to report a vulnerability
|-- CODE_OF_CONDUCT.md  Community rules
|-- LICENSE             MIT license
```

See [Repository structure](docs/repository-structure.md) for why each folder exists.

## Development

The database runs in Docker on 127.0.0.1:5432, the backend on http://127.0.0.1:8000 and the frontend on http://127.0.0.1:3000. Setup, run and check commands, and the environment variables, are in [Development workflow](docs/development.md).

See [Contributing](CONTRIBUTING.md) before opening a pull request.

## Roadmap

1. Stage 1: Repository foundation
2. Stage 2: Application skeleton
3. Stage 3: Conversations
4. Stage 4: Memory extraction and storage
5. Stage 5: Memory retrieval
6. Stage 6: Memory controls and upkeep
7. Stage 7: Evaluation and observability
8. Stage 8: Deployment and v1.0.0

See [Roadmap](docs/roadmap.md) for what each stage covers.

## Contributing

Every change starts from an issue. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## Security

Do not commit credentials, tokens, private keys or user data. Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## License

eRecall is released under the [MIT License](LICENSE).
