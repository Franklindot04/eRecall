# Backend

This folder holds the eRecall API, built with Python, FastAPI and Pydantic. It stores conversations, messages and memories in PostgreSQL, gets replies from a chat provider, extracts memories from user messages, and retrieves related memories for each new message.

## Endpoints

| Method and path | What it does |
| --- | --- |
| `GET /health` | Returns `{"status": "ok"}`. |
| `POST /conversations` | Creates a conversation for the local user. Body: `{"title": "..."}`, optional. |
| `GET /conversations` | Lists conversations, newest first. |
| `GET /conversations/{id}` | Returns one conversation with its messages, oldest first. 404 if it does not exist. |
| `POST /conversations/{id}/messages` | Body: `{"content": "..."}`, 1 to 8000 characters. Stores the user message, sends the whole conversation to the provider, stores the reply and returns both. The draft instruction is sent first, then the related memories as one system message; neither is stored. Returns the user message, the reply, and `memories_used`: a list of `{id, type, content}` for the memories that were sent. Returns 502 with a plain message if the provider fails; the user message is kept. After a successful reply, memory extraction for the user message runs in the background. |
| `DELETE /conversations/{id}` | Deletes a conversation with its messages and their memories. Each memory's vector is removed from the vector store first. Returns 204, or 404 if it does not exist. |
| `GET /memories` | Lists the local user's memories, newest first, with `id`, `type`, `content`, `confidence`, `status`, `edited`, `created_at`, `updated_at`, `source_message_id`, `conversation_id` and `conversation_title`. Query parameter `status` is `active` (the default), `archived` or `all`. Optional `conversation_id` limits the list to one conversation. |
| `PATCH /memories/{id}` | Body: any of `content` (1 to 500 characters), `type` and `status` (`active` or `archived`). New content is embedded again and its vector upserted. A change to content or type sets `edited` to true and `confidence` to 1.0. A status change is copied to the vector store. Returns the memory, or 404. |
| `DELETE /memories/{id}` | Deletes the memory and its vector. Returns 204, or 404. |
| `GET /memories/export` | Downloads every memory, active and archived, as `erecall-memories.json`: `{"memories": [...]}` with type, content, confidence, status, `edited`, `created_at`, `updated_at`, the source message id and text, and the conversation id and title. Vectors are never included. |

A conversation without a title takes the start of its first message as its title. Every route works on the local user's data only; another user's conversation or memory returns 404.

## What is here

1. `app/main.py`: builds the FastAPI app, the database engine, the chat provider, the embedding provider, the vector store and CORS.
2. `app/config.py`: reads settings from environment variables and `backend/.env` with pydantic-settings.
3. `app/dependencies.py`: request dependencies shared by the routes.
4. `app/conversations.py`: the conversation routes.
5. `app/memories.py`: the memory routes.
6. `app/schemas.py`: request and response models.
7. `app/db/`: SQLAlchemy models for users, conversations, messages and memories, and the session factory.
8. `app/providers/`: the `ChatProvider` protocol, `FakeChatProvider` and `CompatibleChatProvider`.
9. `app/chat/`: the draft instruction sent first with every chat request.
10. `app/memory/`: the `MemoryExtractor` protocol, `FakeMemoryExtractor`, `LanguageModelMemoryExtractor`, the `MemoryReconciler` protocol with `FakeMemoryReconciler` and `LanguageModelMemoryReconciler` in `reconcile.py`, the service that stores extracted memories, indexing of new memories, and retrieval in `retrieval.py`.
11. `app/embeddings/`: the `EmbeddingProvider` protocol, `FakeEmbeddingProvider`, `CompatibleEmbeddingProvider`, and the reindex command.
12. `app/vectors/`: the `VectorStore` protocol and `PgVectorStore`, the only code that touches the `memory_embeddings` table.
13. `app/maintenance/`: upkeep commands: removing empty conversations and archiving old event memories.
14. `migrations/` and `alembic.ini`: database migrations.
15. `tests/`: tests for the API, the providers, memory extraction, reconciliation, memory controls, embeddings, the vector store, retrieval, the draft instruction, the upkeep commands, the migrations, health and CORS.
16. `pyproject.toml`: dependencies and the ruff, mypy and pytest settings.
17. `uv.lock`: the locked dependency versions.
18. `.python-version`: the Python version, 3.14.
19. `.env.example`: every backend variable, with empty values.

## Requirements

1. [uv](https://docs.astral.sh/uv/). It installs Python 3.14 if it is missing.
2. The PostgreSQL database from `compose.yaml` at the repository root. It uses the `pgvector/pgvector:pg18` image, which includes the pgvector extension.

## Run it

From the repository root, start the database and create the settings file:

```bash
docker compose up -d db
cp backend/.env.example backend/.env
```

Fill in `ERECALL_DATABASE_URL` and `ERECALL_TEST_DATABASE_URL` in `backend/.env`. Then, from `backend/`:

```bash
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

The API listens on http://127.0.0.1:8000. Try http://127.0.0.1:8000/health, or http://127.0.0.1:8000/docs for the generated API page.

## See extracted memories

With the fake provider, sentences such as "Remember that I like green tea", "My name is Ada", "I want to learn to swim" or "I've stopped learning Rust" produce memories. Send one and list the memories:

```bash
curl -s -X POST http://127.0.0.1:8000/conversations
curl -s -X POST http://127.0.0.1:8000/conversations/<conversation id>/messages -H "Content-Type: application/json" -d '{"content": "Remember that I like green tea"}'
curl -s http://127.0.0.1:8000/memories
```

The last call returns a `preference` memory with the content "The user likes green tea." and the id of the message it came from. Add `?conversation_id=<conversation id>` to see only one conversation's memories.

## How retrieval works

1. When extraction stores a memory, the embedding provider turns its content into a vector of 1536 numbers and the vector store keeps it, with the memory's user and status. If embedding fails, the memory is kept without a vector.
2. When a new message arrives, it is embedded and the vector store is searched for the local user's active memories, most similar first, at most `ERECALL_RETRIEVAL_LIMIT`, each with a cosine similarity of at least `ERECALL_RETRIEVAL_MIN_SIMILARITY`. The memories are then loaded from PostgreSQL in that order.
3. If any were found, one system message goes first in the history sent to the chat provider: a short instruction followed by the memories as a numbered list. It is not stored.
4. If embedding or search fails, only the error type is logged and the reply goes ahead with no memories.

With the fake provider, send "Remember that I like green tea" in one conversation and "What drink do I like?" in a new one. The second response has the tea memory in `memories_used`.

Archived memories and memories without a vector are never used. Deleting a memory, or the message, conversation or user it came from, removes its vector in the same transaction.

## How new memories are reconciled

1. A candidate whose text matches an active memory, ignoring case and surrounding spaces, is skipped.
2. Otherwise it is embedded, and the vector store gives the user's three most similar active memories at or above `ERECALL_MEMORY_RECONCILE_MIN_SIMILARITY`.
3. The reconciler chosen by `ERECALL_LLM_PROVIDER` decides: `keep`, `skip`, or `replace`, which stores the new memory and archives the listed ones in the database and the vector store. The reconciler also gets the text of the user message the candidate came from. `FakeMemoryReconciler` skips when a memory of the same type has similarity 0.9 or more; otherwise, when the message holds "stopped", "no longer", "quit" or "don't ... anymore", it replaces the memories with similarity 0.6 or more; otherwise it keeps. `LanguageModelMemoryReconciler` sends the message, cut to 1000 characters, the new memory and the existing memories numbered from 1, and asks the chat provider for `{"decision": "keep" | "skip" | "replace", "replace": [number, ...]}`. It replaces when the new memory updates or contradicts an existing one, or when the message says an existing one is no longer true.
4. Any error or reply that cannot be read keeps the new memory. Only ids and error types are logged.

Candidates from one message are handled one at a time, so a later one is compared with an earlier one. See [ADR 0010](../docs/adr/0010-reconcile-new-memories-and-let-users-control-them.md).

## Draft blocks

`DRAFT_INSTRUCTION` in `app/chat/instructions.py` is the first message of every chat request. It asks the model to put only the part of a reply that the user will take and use elsewhere, such as an email, a letter, a story, a README or a document, in a fenced block opened with four backticks and `draft`, or `draft markdown` for Markdown. Four backticks keep any code fences inside intact. Lead-ins, answers, explanations, advice and small talk stay outside, and code stays in normal code blocks. When it is unclear, or when the user asks for no copy button or says they do not want their text in a copy box, the model uses no draft block. The frontend turns these blocks into draft cards. There is no setting for copy buttons; a lasting preference the user states is kept as a normal memory.

## Reindex memories

```bash
uv run python -m app.embeddings.reindex --missing-only
uv run python -m app.embeddings.reindex
```

The first fills in vectors only for active memories that have none. The second embeds every active memory again, which is needed after changing the embedding model. `--batch-size` sets how many memories go in one request (default 100). It uses the embedding provider and vector store chosen by the settings and prints counts only. Running it after switching `ERECALL_VECTOR_STORE` is how memories move to a new store.

## Remove empty conversations

Earlier versions of the chat page saved a conversation as soon as "New conversation" was clicked, which could leave conversations with no messages. To remove them from your local database:

```bash
uv run python -m app.maintenance.remove_empty_conversations --dry-run
uv run python -m app.maintenance.remove_empty_conversations
```

The first prints how many of the local user's conversations have no messages, without deleting anything. The second deletes them and prints the count. Conversations with messages are never touched. It is for local use only.

## Archive old event memories

```bash
uv run python -m app.maintenance.archive_stale_memories --dry-run
uv run python -m app.maintenance.archive_stale_memories
```

The first prints how many active event memories have not changed for `ERECALL_EVENT_MEMORY_DAYS` days (default 90), without changing anything. The second archives them, sets their vectors to archived, and prints the count. Facts, preferences, goals and memories the user edited are never archived by it.

## Check it

```bash
uv sync --locked
uv run ruff check .
uv run ruff format --check .
uv run mypy app
uv run pytest
```

The tests need the database running and `ERECALL_TEST_DATABASE_URL` set. They run the migrations on the test database first and clear its conversation, message, memory and memory vector tables around each test. They never call a real provider. CI runs the same commands on every pull request, with its own PostgreSQL service.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `ERECALL_CORS_ORIGINS` | `http://127.0.0.1:3000` | Comma-separated list of origins allowed to call the API from a browser. |
| `ERECALL_DATABASE_URL` | none, required | Database for the app and the migrations. |
| `ERECALL_TEST_DATABASE_URL` | none, required for tests | Database for the tests. |
| `ERECALL_LOCAL_USER_NAME` | `Local user` | Display name used to find the local user. |
| `ERECALL_LLM_PROVIDER` | `fake` | `fake` or `compatible`. |
| `ERECALL_LLM_BASE_URL` | none | Base URL of a chat completions service. Required for `compatible`. |
| `ERECALL_LLM_API_KEY` | none | Bearer key for that service. Required for `compatible`. |
| `ERECALL_LLM_MODEL` | none | Model name. Required for `compatible`. |
| `ERECALL_LLM_TIMEOUT_SECONDS` | `60` | How long to wait for a reply. |
| `ERECALL_MEMORY_EXTRACTION_ENABLED` | `true` | Set to `false` to stop extracting memories from new messages. |
| `ERECALL_VECTOR_STORE` | `pgvector` | Where memory vectors are kept. Only `pgvector` is supported; any other value stops the backend at startup. |
| `ERECALL_EMBEDDING_MODEL` | none | Embedding model. Required for `compatible`. |
| `ERECALL_RETRIEVAL_LIMIT` | `5` | Most memories added to one reply, from 1 to 50. |
| `ERECALL_RETRIEVAL_MIN_SIMILARITY` | `0.15` | Lowest cosine similarity, from -1 to 1, for a memory to be used. |
| `ERECALL_MEMORY_RECONCILE_MIN_SIMILARITY` | `0.6` | Lowest cosine similarity, from -1 to 1, for a stored memory to be compared with a new one. |
| `ERECALL_EVENT_MEMORY_DAYS` | `90` | Days without a change after which the archive command archives an event memory. |

Environment variables take priority over `backend/.env`. Empty values count as not set.

See [Development workflow](../docs/development.md) for setting up the database and both apps together.
