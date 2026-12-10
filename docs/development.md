# Development Workflow

This page covers how to run and check eRecall locally. Tooling is added only when there is code for it to check.

## Local development

eRecall runs as three local pieces, all on 127.0.0.1:

| Piece | Folder | Address |
| --- | --- | --- |
| PostgreSQL database | `compose.yaml` | 127.0.0.1:5432 |
| Backend API | `backend/` | http://127.0.0.1:8000 |
| Frontend | `frontend/` | http://127.0.0.1:3000 |

### Requirements

1. Docker with Docker Compose, for the database.
2. [uv](https://docs.astral.sh/uv/) for the backend. It installs Python 3.14 when needed.
3. Node.js 26 and npm for the frontend. `frontend/.nvmrc` holds the version for nvm.

### 1. Create the .env files

Two files hold local settings and secrets. Both are ignored by git.

```bash
cp .env.example .env
cp backend/.env.example backend/.env
```

1. In `.env`, set `ERECALL_DB_PASSWORD` to a password of your choice. Docker Compose reads it when it creates the database.
2. In `backend/.env`, set `ERECALL_DATABASE_URL` and `ERECALL_TEST_DATABASE_URL` with the same password:

```text
ERECALL_DATABASE_URL=postgresql+asyncpg://erecall:<password>@127.0.0.1:5432/erecall
ERECALL_TEST_DATABASE_URL=postgresql+asyncpg://erecall:<password>@127.0.0.1:5432/erecall_test
```

Leave a value empty to use its default. Environment variables take priority over `backend/.env`.

### 2. Start the database

```bash
docker compose up -d db
docker compose ps
```

Wait until the `db` service shows `healthy`. The image is `pgvector/pgvector:pg18`, PostgreSQL 18 with the pgvector extension. The first start creates two databases: `erecall` for the app and `erecall_test` for the tests. The data lives in the `erecall-db-data` volume, so it survives restarts.

The test database is created by `infrastructure/postgres/init/01-create-test-database.sql`, which only runs when the volume is new. To start over with empty databases, run `docker compose down -v` and start again. This deletes all local data.

### 3. Run the migrations

```bash
cd backend
uv sync
uv run alembic upgrade head
```

The first migration creates the `users`, `conversations` and `messages` tables and adds one user named "Local user". Until there is sign-in, every conversation belongs to this user. The second migration creates the `memories` table. The third creates the `vector` extension and the `memory_embeddings` table. The fourth adds `memories.edited`, which is true once you change a memory's text or type.

If you already had memories before the third migration, give them vectors once:

```bash
uv run python -m app.embeddings.reindex --missing-only
```

### 4. Start the backend

```bash
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Open http://127.0.0.1:8000/health. It returns `{"status": "ok"}`. The backend stops at startup with a clear message if `ERECALL_DATABASE_URL` is missing, if the compatible provider is chosen without its settings, or if `ERECALL_VECTOR_STORE` names a store that does not exist.

### 5. Start the frontend

In a second terminal:

```bash
cd frontend
npm ci
npm run dev
```

Open http://127.0.0.1:3000. The left side lists conversations and has a "New conversation" button. "New conversation" opens a draft that is kept only in the page; it is saved, and added to the list, when its first message is sent. Type a message and press Enter or Send. Replies are shown as Markdown, with headings, lists, code, tables and links; your own messages are shown as plain text. When a reply used stored memories, a muted line under it says how many and expands to list them. Each conversation in the list has a Delete button; it asks for confirmation in place and deletes the memories from that conversation too. Deleting the open conversation returns to a draft. A link to `/?conversation=<id>` opens that conversation. The header shows `Backend: ok` when the backend is running and `Backend: unreachable` when it is not. Drafts the reply was asked to write, such as an email or a README, appear as cards with a Copy button, and code blocks show their language and a Copy button. See [Draft blocks and copy buttons](#draft-blocks-and-copy-buttons).

### Choosing a provider

`ERECALL_LLM_PROVIDER` in `backend/.env` picks where replies come from:

1. `fake`, the default. Replies with `You said: ` and your last message. No network call, no key. The tests use it.
2. `compatible`. Sends the conversation to a service that accepts the chat completions format, at `{ERECALL_LLM_BASE_URL}/chat/completions`, with `ERECALL_LLM_API_KEY` as a bearer token and `ERECALL_LLM_MODEL` as the model. Embeddings go to `{ERECALL_LLM_BASE_URL}/embeddings` with `ERECALL_EMBEDDING_MODEL`. All four must be set, or the backend will not start.

If the provider fails, the API returns status 502 with a plain message, keeps the user message, and the page shows the message. See [ADR 0006](adr/0006-use-a-chat-completions-compatible-provider-interface.md).

### Memory extraction

After each reply is stored, the backend looks for things worth keeping in the user message and stores them as memory records. This runs in the background, so the reply never waits for it. The provider setting also picks the extractor:

1. With `fake`, `FakeMemoryExtractor` matches clear first-person sentences such as "Remember that ...", "My name is ...", "I like ...", "I don't like ...", "I am learning ...", "I want to ..." and "I've stopped ..." or "I no longer ...". The last two give a fact such as "The user has stopped learning Rust." Anything else gives no memories.
2. With `compatible`, `LanguageModelMemoryExtractor` asks the same service for a JSON list of memories and keeps only the items that pass validation. Its instruction defines each type: a fact is who the user is and their situation, a preference is what they like, dislike or prefer, an event is something that happened or is planned at a point in time, and a goal is something they are working towards or learning. When the user says something about them ended or changed, it writes the new situation, such as "The user now lives in Berlin."

Set `ERECALL_MEMORY_EXTRACTION_ENABLED=false` in `backend/.env` to turn extraction off. If the provider failed and the API returned 502, no extraction runs. See [ADR 0007](adr/0007-store-memories-as-records-linked-to-source-messages.md).

To see extracted memories locally, with the backend running on the fake provider:

```bash
curl -s -X POST http://127.0.0.1:8000/conversations
curl -s -X POST http://127.0.0.1:8000/conversations/<conversation id>/messages -H "Content-Type: application/json" -d '{"content": "Remember that I like green tea"}'
curl -s http://127.0.0.1:8000/memories
```

`GET /memories` lists the active memories, newest first, each with its type, content, confidence, status, `edited`, `created_at`, `updated_at`, `source_message_id`, `conversation_id` and `conversation_title`. Add `?status=archived` or `?status=all` to see archived memories, and `?conversation_id=<conversation id>` to see one conversation's memories. You can also open http://127.0.0.1:8000/docs and call the endpoints from there, or open the Memories page in the frontend. See [Memory controls](#memory-controls).

### Memory retrieval

Each stored memory is turned into a vector of 1536 numbers by an embedding provider and kept in a vector store. Before each reply, the backend embeds the new user message, finds the local user's active memories closest to it, and sends them first, as one system message, to the chat provider. The system message tells the provider these are things the user shared before, to use them when relevant and not to repeat them back unless asked. It is never stored as a conversation message.

1. The embedding provider follows `ERECALL_LLM_PROVIDER`. With `fake`, `FakeEmbeddingProvider` hashes the words of each text into a vector with no network call, so texts that share words come out as similar. With `compatible`, `CompatibleEmbeddingProvider` sends texts to `{ERECALL_LLM_BASE_URL}/embeddings` with the same key and the model in `ERECALL_EMBEDDING_MODEL`. The backend will not start without that model.
2. The vector store is chosen by `ERECALL_VECTOR_STORE`. Only `pgvector` is supported: vectors live in the `memory_embeddings` table in the same PostgreSQL database. Qdrant is planned as the next store, tracked in issue #13. See [ADR 0008](adr/0008-start-with-pgvector-behind-a-vector-store-interface.md).
3. At most `ERECALL_RETRIEVAL_LIMIT` memories are used, each with a cosine similarity of at least `ERECALL_RETRIEVAL_MIN_SIMILARITY`. Archived memories and memories without a vector are never used.
4. New memories are embedded right after extraction stores them. If that fails, the memory is kept without a vector.
5. If embedding or search fails while answering, the reply goes ahead without memories.

The response of `POST /conversations/{id}/messages` lists the memories that were sent in `memories_used`. Under such a reply, the chat page shows "Used 1 memory" or "Used N memories", which expands to list them. Try it with the fake provider: send "Remember that I like green tea" in one conversation, then "What drink do I like?" in a new one.

### Memory upkeep

Before a new memory is stored, it is compared with what is already there. See [ADR 0010](adr/0010-reconcile-new-memories-and-let-users-control-them.md).

1. A memory whose text matches an active memory, ignoring case and surrounding spaces, is skipped.
2. Otherwise it is embedded, and the three most similar active memories with a cosine similarity of at least `ERECALL_MEMORY_RECONCILE_MIN_SIMILARITY` (default 0.6) are found.
3. A reconciler decides: keep the new memory, skip it because it repeats one, or keep it and archive the ones it replaces. It also gets the user message the memory came from. With `fake`, `FakeMemoryReconciler` skips when a memory of the same type has a similarity of 0.9 or more. Otherwise, when the message holds a clear ending phrase ("stopped", "no longer", "quit" or "don't ... anymore"), it replaces the memories with a similarity of 0.6 or more. Otherwise it keeps. With `compatible`, `LanguageModelMemoryReconciler` sends the message, cut to 1000 characters, with the memories and asks the chat service. It replaces when the new memory updates or contradicts one about the same thing, or when the message says an existing memory is no longer true.
4. Any error keeps the new memory. Archived memories are archived in the vector store too, so retrieval stops using them.

With the fake provider, send "I like green tea" and then "I like the green tea": the second is skipped. Send "I am learning Rust" and then "I've stopped learning Rust. I'm learning Go now.": "The user is learning Rust." is archived, and "The user has stopped learning Rust." and "The user is learning Go now." are active.

### Memory controls

The Memories page at http://127.0.0.1:3000/memories, linked from "Memories" in the header, lists memories with their type, text and the conversation they came from. The conversation title links back to it in the chat. Memories you changed show an "Edited" mark. Use Active, Archived and All to filter. Each memory can be edited in place (text and type), archived or restored, and deleted after a second confirming "Delete". "Export" downloads every memory as `erecall-memories.json`.

The endpoints behind it:

1. `PATCH /memories/{id}` with any of `content`, `type` and `status`. A new text is embedded again. A change to text or type sets `edited` to true and confidence to 1.0.
2. `DELETE /memories/{id}` deletes the memory and its vector.
3. `GET /memories/export` returns every memory, active and archived, with its source message text and conversation, as a JSON file. Vectors are never included.
4. `DELETE /conversations/{id}` deletes a conversation with its messages, memories and vectors.

Unknown ids, and ids that belong to another user, return 404.

### Archiving old event memories

Events, such as a trip next week, stop being true. Facts, preferences and goals do not. From `backend/`:

```bash
uv run python -m app.maintenance.archive_stale_memories --dry-run
uv run python -m app.maintenance.archive_stale_memories
```

1. `--dry-run` prints how many active event memories have an `updated_at` older than `ERECALL_EVENT_MEMORY_DAYS` (default 90), and changes nothing.
2. Without it, those memories are archived, their vectors get the archived status, and the count is printed.
3. Memories you edited are never archived by it. Restoring an archived memory gives it a new `updated_at`.

### Draft blocks and copy buttons

Every chat request starts with a fixed system instruction, before the memory system message when there is one. It asks the model to decide, from what the user asked, whether part of the reply is meant to be taken and used somewhere else, such as an email, a letter, a poem, a README or a document. Only that part goes in a fenced block that opens with four backticks and the info string `draft`, or `draft markdown` for Markdown. Answers, explanations, advice and small talk are never drafts, and code stays in normal code blocks. The instruction is the `DRAFT_INSTRUCTION` constant in `backend/app/chat/instructions.py` and is never stored.

The chat page shows a `draft` block as a card with a "Draft" label and a Copy button that copies plain text, and a `draft markdown` block as a card whose Copy button copies the Markdown source. Other fenced code blocks show their language and a Copy button that copies the code exactly. Inline code and your own messages never get a button.

There is no setting for copy buttons: the model alone decides which part of a reply goes in a draft block. If you ask for no copy button, or say you do not want your text in a copy box, the instruction tells the model to write that reply as normal Markdown. A lasting preference you state is kept as a normal memory and reaches the model through retrieval. See [ADR 0009](adr/0009-mark-drafts-with-a-fenced-block-chosen-by-the-model.md).

To try it with the fake provider, which repeats your message, send a message that holds a block itself, for example a four-backtick `draft` block or a fenced `rust` block.

### Reindexing memories

The reindex command embeds every active memory and stores its vector in the selected store, in batches. From `backend/`:

```bash
uv run python -m app.embeddings.reindex --missing-only
uv run python -m app.embeddings.reindex
```

1. `--missing-only` fills in only the memories that have no vector yet, for example after an embedding failure or after the upgrade to migration 0003.
2. Without it, every active memory is embedded again. Run this after changing the embedding model, since vectors from different models cannot be compared.
3. `--batch-size` sets how many memories go in one embedding request. The default is 100.

It prints counts only. It is also how memories move to another vector store later: add the store, switch `ERECALL_VECTOR_STORE`, and run it.

### Removing empty conversations

Before drafts, every click on "New conversation" saved an empty conversation. To clear those out of your local database, from `backend/`:

```bash
uv run python -m app.maintenance.remove_empty_conversations --dry-run
uv run python -m app.maintenance.remove_empty_conversations
```

1. `--dry-run` prints how many of the local user's conversations have no messages and deletes nothing.
2. Without it, those conversations are deleted and the count is printed. Conversations with messages are kept.

It is for local use only.

### Environment variables

Root `.env`, read by Docker Compose:

| Variable | Default | Purpose |
| --- | --- | --- |
| `ERECALL_DB_PASSWORD` | none, required | Password of the `erecall` database user. |

`backend/.env`, read by the backend and by alembic:

| Variable | Default | Purpose |
| --- | --- | --- |
| `ERECALL_CORS_ORIGINS` | `http://127.0.0.1:3000` | Comma-separated list of browser origins allowed to call the API. |
| `ERECALL_DATABASE_URL` | none, required | Database for the app and the migrations. |
| `ERECALL_TEST_DATABASE_URL` | none, required for tests | Database for the tests. Its tables are cleared during test runs. |
| `ERECALL_LOCAL_USER_NAME` | `Local user` | Display name used to find the local user. |
| `ERECALL_LLM_PROVIDER` | `fake` | `fake` or `compatible`. |
| `ERECALL_LLM_BASE_URL` | none | Base URL of the chat completions service. Required for `compatible`. |
| `ERECALL_LLM_API_KEY` | none | Bearer key for the service. Required for `compatible`. Never logged or returned. |
| `ERECALL_LLM_MODEL` | none | Model name sent with each request. Required for `compatible`. |
| `ERECALL_LLM_TIMEOUT_SECONDS` | `60` | How long to wait for a reply. |
| `ERECALL_MEMORY_EXTRACTION_ENABLED` | `true` | Set to `false` to stop extracting memories from new messages. |
| `ERECALL_VECTOR_STORE` | `pgvector` | Where memory vectors are kept. Only `pgvector` is supported; any other value stops the backend at startup. |
| `ERECALL_EMBEDDING_MODEL` | none | Embedding model sent to `{ERECALL_LLM_BASE_URL}/embeddings`. Required for `compatible`. |
| `ERECALL_RETRIEVAL_LIMIT` | `5` | Most memories added to one reply, from 1 to 50. |
| `ERECALL_RETRIEVAL_MIN_SIMILARITY` | `0.15` | Lowest cosine similarity, from -1 to 1, for a memory to be used. |
| `ERECALL_MEMORY_RECONCILE_MIN_SIMILARITY` | `0.6` | Lowest cosine similarity, from -1 to 1, for a stored memory to be compared with a new one. |
| `ERECALL_EVENT_MEMORY_DAYS` | `90` | Days without a change after which the archive command archives an event memory. |

Frontend, in `frontend/.env.local`:

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `http://127.0.0.1:8000` | Base URL of the backend API. Read at build time. |

If you change the frontend port or address, add the new origin to `ERECALL_CORS_ORIGINS`.

## Checks

Run these before opening a pull request. CI runs the same commands in two jobs, `backend` and `frontend`, on every pull request and on every push to `main`. The backend job starts its own PostgreSQL 18 service with pgvector, from the same `pgvector/pgvector:pg18` image, with no password. See `.github/workflows/ci.yml`.

Backend, from `backend/`, with the database running:

```bash
uv sync --locked
uv run ruff check .
uv run ruff format --check .
uv run mypy app
uv run pytest
```

1. ruff lints and formats the code, with a line length of 100.
2. mypy checks `app/` in strict mode.
3. pytest runs the tests in `backend/tests/`. It runs the migrations on the test database once, then clears the conversation, message, memory and memory vector tables around each test. The tests use the fake or scripted providers only.

Frontend, from `frontend/`:

```bash
npm ci
npm run lint
npm run typecheck
npm run build
```

1. ESLint lints the code with the Next.js rules.
2. `tsc --noEmit` checks the types.
3. `next build` confirms the app builds.

Markdown checks arrive once there are enough docs to need them.

## Database changes

1. Change the models in `backend/app/db/models.py`.
2. Create a migration from `backend/`: `uv run alembic revision --autogenerate -m "short description"`.
3. Read the generated file in `backend/migrations/versions/` and fix it by hand where needed.
4. Run `uv run alembic upgrade head` and the tests.

## Testing

Tests grow with the risk of the code:

1. Unit tests for domain logic and provider interfaces.
2. Contract tests for shared schemas.
3. Integration tests for storage, retrieval and the API.
4. Browser tests for the main user flows once a client exists.
5. Regression tests for memory extraction, retrieval and upkeep.

## Configuration and secrets

1. Use environment variables for configuration.
2. Keep `.env` files local. They are ignored by git.
3. `.env.example` and `backend/.env.example` list every variable with empty values. Copy them and fill in your own.
4. Never commit real credentials, tokens, private keys or user data.

## Dependencies

1. Use the standard library or the framework before adding a package.
2. Write an ADR when a dependency shapes the design.
3. Do not add a service or library before the stage that needs it.
4. Weigh security, upkeep, portability and cost.

## Documentation

1. [README](../README.md): project overview.
2. [Architecture](architecture.md): system shape and boundaries.
3. [Roadmap](roadmap.md): the stages.
4. [Repository structure](repository-structure.md): what each folder is for.
5. [ADRs](adr/README.md): decisions with long-term effects.
6. [Contributing](../CONTRIBUTING.md) and [Security](../SECURITY.md): how to take part and how to report problems.

## Pull requests

Every pull request links an issue, uses the template headings and stays small. Update the docs when behavior, architecture or the contributor workflow changes. See [CONTRIBUTING.md](../CONTRIBUTING.md).
