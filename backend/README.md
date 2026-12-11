# Backend

This folder holds the eRecall API, built with Python, FastAPI and Pydantic. It stores conversations, messages and memories in PostgreSQL, gets replies from a chat provider, extracts memories from user messages, and retrieves related memories for each new message.

## Endpoints

| Method and path | What it does |
| --- | --- |
| `GET /health` | Returns `{"status": "ok"}`. |
| `POST /conversations` | Creates a conversation for the local user. Body: `{"title": "..."}`, optional. |
| `GET /conversations` | Lists conversations by last activity, newest first. Each stored message sets the conversation's `updated_at`. |
| `GET /conversations/{id}` | Returns one conversation with its messages, oldest first. 404 if it does not exist. |
| `POST /conversations/{id}/messages` | Body: `{"content": "..."}`, 1 to 8000 characters. Stores the user message, sends the whole conversation to the provider, stores the reply and returns both. The draft instruction is sent first, then the related memories as one system message; neither is stored. Returns the user message, the reply, and `memories_used`: a list of `{id, type, content, applies_to_every_reply}` for the memories that were sent, every-reply memories first. Returns 502 with a plain message if the provider fails; the user message is kept, and `POST /conversations/{id}/reply` asks for the reply again. After a successful reply, memory extraction for the user message runs in the background. |
| `POST /conversations/{id}/reply` | Asks again for a reply to the last message, when it is a user message without a reply, such as after a 502. Uses the same steps as sending a message and does not store the user message again. Returns 200 with the same body as sending a message, where `user_message` is the one already stored; 404 if the conversation does not exist; 409 when it has no messages or its last message is already a reply; 502 if the provider fails, with nothing new stored. |
| `POST /conversations/{id}/messages/stream` | The streamed form of `POST /conversations/{id}/messages`. Same body and same checks: 404 and 422 come back as normal JSON before any event. Stores the user message first, then answers with server-sent events (`text/event-stream`) as the reply is written. See [Streamed replies](#streamed-replies). |
| `POST /conversations/{id}/reply/stream` | The streamed form of `POST /conversations/{id}/reply`, for a last message without a reply. 404 and 409 come back as normal JSON before any event; nothing but the reply is added. |
| `DELETE /conversations/{id}` | Deletes a conversation with its messages and their memories. Each memory's vector is removed from the vector store first. Returns 204, or 404 if it does not exist. |
| `GET /memories` | Lists the local user's memories, newest first, with `id`, `type`, `content`, `confidence`, `status`, `edited`, `applies_to_every_reply`, `created_at`, `updated_at`, `source_message_id`, `conversation_id` and `conversation_title`. Query parameter `status` is `active` (the default), `archived` or `all`. Optional `conversation_id` limits the list to one conversation. |
| `PATCH /memories/{id}` | Body: any of `content` (1 to 500 characters), `type`, `status` (`active` or `archived`) and `applies_to_every_reply` (`true` or `false`). New content is embedded again and its vector upserted. A change to content or type sets `edited` to true and `confidence` to 1.0; changing `applies_to_every_reply` does not. A status change is copied to the vector store. Returns the memory, or 404. |
| `DELETE /memories/{id}` | Deletes the memory and its vector. Returns 204, or 404. |
| `GET /memories/export` | Downloads every memory, active and archived, as `erecall-memories.json`: `{"memories": [...]}` with type, content, confidence, status, `edited`, `applies_to_every_reply`, `created_at`, `updated_at`, the source message id and text, and the conversation id and title. Vectors are never included. |
| `GET /profile` | Returns the local user's `display_name` and `initials` (up to two capital letters, from the first and last words). Both are `null` while no name is set, which is while the name is still the placeholder in `ERECALL_LOCAL_USER_NAME`. |
| `PATCH /profile` | Body: `{"display_name": "..."}`. The name is trimmed and must be 1 to 60 characters; anything else, or any other field, returns 422 and changes nothing. Returns the profile as `GET /profile` does. |

A conversation without a title takes the start of its first message as its title. Every route works on the local user's data only; another user's conversation or memory returns 404.

Every message has `stopped`, true for a streamed reply that was stopped before it was finished.

## Streamed replies

The two streaming endpoints send these events, in this order. Each is an `event:` line with the name and a `data:` line with JSON, followed by a blank line.

| Event | Data | When |
| --- | --- | --- |
| `start` | `{"user_message": {...}}`, the stored user message | Once, first. |
| `memories` | `{"memories": [...]}`, as `memories_used` | Once, after retrieval. |
| `delta` | `{"text": "..."}`, the next piece of the reply | Many times. Joined, the pieces are the reply. |
| `done` | `{"assistant_message": {...}}`, the stored reply | Last, when the reply worked. |
| `error` | `{"message": "...", "user_message_kept": true}` | Last, when the reply failed. The flag says the user message is stored, so the reply can be asked for again with `POST /conversations/{id}/reply/stream`. |

1. The reply uses the same steps as one that is not streamed: retrieval with the every-reply memories, the draft instruction with the name line, `updated_at`, the `chat.reply` span and the reply metrics.
2. The reply is written by a task of its own, with its own database session, so it can finish after the client has gone.
3. When the client goes away before the end, for example after Stop in the chat, the text written so far is stored as the reply with `stopped` set to true, and memory extraction is skipped for it. When nothing was written yet, no reply is stored and the user message stays without one.
4. When the provider fails partway through, nothing is stored for the reply and `error` is sent.
5. After `done`, memory extraction for the user message runs in the same task. The stream does not wait for it.
6. `CompatibleChatProvider` asks the service for `"stream": true` and reads its `data:` lines until `data: [DONE]`. `FakeChatProvider` sends its reply one word at a time, with a pause of `ERECALL_FAKE_STREAM_DELAY_MS` between words; the tests set it to 0.

Try it with the fake provider, after creating a conversation:

```bash
curl -N -X POST http://127.0.0.1:8000/conversations/<conversation id>/messages/stream \
  -H "Content-Type: application/json" -d '{"content": "Hello there"}'
```

See [ADR 0013](../docs/adr/0013-stream-replies-with-server-sent-events.md).

## What is here

1. `app/main.py`: builds the FastAPI app, the database engine, the chat provider, the embedding provider, the vector store and CORS.
2. `app/config.py`: reads settings from environment variables and `backend/.env` with pydantic-settings.
3. `app/dependencies.py`: request dependencies shared by the routes.
4. `app/conversations.py`: the conversation routes.
5. `app/memories.py`: the memory routes.
6. `app/profile.py`: the profile routes, the display name and the initials.
7. `app/schemas.py`: request and response models.
8. `app/db/`: SQLAlchemy models for users, conversations, messages and memories, finding the local user, and the session factory.
9. `app/providers/`: the `ChatProvider` protocol with its `reply` and `stream` methods, `ChatStream`, `FakeChatProvider` and `CompatibleChatProvider`.
10. `app/chat/`: the instruction sent first with every chat request: the draft guidance and, when a name is set, the line with the user's name.
11. `app/memory/`: the `MemoryExtractor` protocol, `FakeMemoryExtractor`, `LanguageModelMemoryExtractor`, the `MemoryReconciler` protocol with `FakeMemoryReconciler` and `LanguageModelMemoryReconciler` in `reconcile.py`, the service that stores extracted memories, indexing of new memories, and retrieval in `retrieval.py`.
12. `app/embeddings/`: the `EmbeddingProvider` protocol, `FakeEmbeddingProvider`, `CompatibleEmbeddingProvider`, and the reindex command.
13. `app/vectors/`: the `VectorStore` protocol and `PgVectorStore`, the only code that touches the `memory_embeddings` table.
14. `app/maintenance/`: upkeep commands: removing empty conversations and archiving old event memories.
15. `app/observability/`: JSON log lines, the request log line, OpenTelemetry set-up, the metrics, and the wrappers that trace provider calls.
16. `app/evals/`: the evaluation command and its suites and scores.
17. `evals/`: the made-up evaluation data, `extraction.json`, `retrieval.json` and `reconcile.json`, and the fake-provider limits in `thresholds.json`.
18. `migrations/` and `alembic.ini`: database migrations.
19. `tests/`: tests for the API, streamed replies, the providers, memory extraction, reconciliation, memory controls, embeddings, the vector store, retrieval, the draft instruction, the profile and the name line, the upkeep commands, the evaluation scores, logs and telemetry, the migrations, health and CORS.
20. `pyproject.toml`: dependencies and the ruff, mypy and pytest settings.
21. `uv.lock`: the locked dependency versions.
22. `.python-version`: the Python version, 3.14.
23. `.env.example`: every backend variable, with empty values.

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

With the fake provider, sentences such as "Remember that I like green tea", "My name is Tobi", "I want to learn to swim" or "I've stopped learning Rust" produce memories. Send one and list the memories:

```bash
curl -s -X POST http://127.0.0.1:8000/conversations
curl -s -X POST http://127.0.0.1:8000/conversations/<conversation id>/messages -H "Content-Type: application/json" -d '{"content": "Remember that I like green tea"}'
curl -s http://127.0.0.1:8000/memories
```

The last call returns a `preference` memory with the content "The user likes green tea." and the id of the message it came from. Add `?conversation_id=<conversation id>` to see only one conversation's memories.

## How retrieval works

1. When extraction stores a memory, the embedding provider turns its content into a vector of 1536 numbers and the vector store keeps it, with the memory's user and status. If embedding fails, the memory is kept without a vector.
2. When a new message arrives, the local user's active memories with `applies_to_every_reply` true are loaded first, newest first, at most `ERECALL_EVERY_REPLY_LIMIT`. These are preferences about how the user wants replies, which share no meaning with most messages, so similarity alone would not find them.
3. Then the message is embedded and the vector store is searched for the user's active memories, most similar first, at most `ERECALL_RETRIEVAL_LIMIT`, each with a cosine similarity of at least `ERECALL_RETRIEVAL_MIN_SIMILARITY`, leaving out any memory already loaded in step 2. The memories are then loaded from PostgreSQL in that order.
4. If any were found, one system message goes first in the history sent to the chat provider: a short instruction followed by the memories as a numbered list, every-reply memories first. It is not stored.
5. If embedding or search fails, only the error type is logged and the reply goes ahead with the every-reply memories only.

With the fake provider, send "Remember that I like green tea" in one conversation and "What drink do I like?" in a new one. The second response has the tea memory in `memories_used`. Send "I prefer short answers" and then any question in a new conversation: the reply preference is in `memories_used` with `applies_to_every_reply` true.

`FakeMemoryExtractor` sets the flag on preferences about answers or replies, such as "I prefer short answers", "Answer in Portuguese" or "Reply without emojis". `LanguageModelMemoryExtractor` asks for `"every_reply": true` on preferences about the length, tone, format or language of replies, or things to leave out of them; anything other than JSON `true` counts as false. A memory that replaces a flagged one keeps the flag. See [ADR 0012](../docs/adr/0012-send-reply-preferences-with-every-reply.md).

Archived memories are never used. Memories without a vector are used only when they apply to every reply. Deleting a memory, or the message, conversation or user it came from, removes its vector in the same transaction.

## How new memories are reconciled

1. A candidate whose text matches an active memory, ignoring case and surrounding spaces, is skipped.
2. Otherwise it is embedded, and the vector store gives the user's three most similar active memories at or above `ERECALL_MEMORY_RECONCILE_MIN_SIMILARITY`.
3. The reconciler chosen by `ERECALL_LLM_PROVIDER` decides: `keep`, `skip`, or `replace`, which stores the new memory and archives the listed ones in the database and the vector store. The reconciler also gets the text of the user message the candidate came from. `FakeMemoryReconciler` skips when a memory of the same type has similarity 0.9 or more; otherwise, when the message holds "stopped", "no longer", "quit" or "don't ... anymore", it replaces the memories with similarity 0.6 or more; otherwise it keeps. `LanguageModelMemoryReconciler` sends the message, cut to 1000 characters, the new memory and the existing memories numbered from 1, and asks the chat provider for `{"decision": "keep" | "skip" | "replace", "replace": [number, ...]}`. It replaces when the new memory updates or contradicts an existing one, or when the message says an existing one is no longer true.
4. Any error or reply that cannot be read keeps the new memory. Only ids and error types are logged.

Candidates from one message are handled one at a time, so a later one is compared with an earlier one. See [ADR 0010](../docs/adr/0010-reconcile-new-memories-and-let-users-control-them.md).

## Draft blocks

`DRAFT_INSTRUCTION` in `app/chat/instructions.py` is the first message of every chat request. It asks the model to put only the part of a reply that the user will take and use elsewhere, such as an email, a letter, a story, a README or a document, in a fenced block opened with four backticks and `draft`, or `draft markdown` for Markdown. Four backticks keep any code fences inside intact. Lead-ins, answers, explanations, advice and small talk stay outside, and code stays in normal code blocks. When it is unclear, or when the user asks for no copy button or says they do not want their text in a copy box, the model uses no draft block. The frontend turns these blocks into draft cards. There is no setting for copy buttons; a lasting preference the user states is kept as a normal memory.

When the user has set a name with `PATCH /profile`, one short line, for example "The user's name is Sam.", is added at the end of this instruction. Without a name the instruction is sent as it is. The line, like the rest of the instruction, is never stored as a message.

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

## Evaluate memory quality

The evaluation suites measure how well memories are found, retrieved and reconciled, on made-up data in `evals/`. From `backend/`, with the database running:

```bash
ERECALL_LLM_PROVIDER=fake uv run python -m app.evals.run --suite all
uv run python -m app.evals.run --suite extraction --report evals/reports/extraction.json
```

`--suite` is `extraction`, `retrieval`, `reconcile` or `all` (the default). The command uses the providers chosen by `ERECALL_LLM_PROVIDER`. Retrieval and reconcile need `ERECALL_TEST_DATABASE_URL`: they run the migrations on the test database, store their memories under a temporary user, and delete that user and everything it owns at the end. While it runs, it writes one line per case to standard error, such as `extraction 7/26`. It prints case names and scores only, never message or memory text. `--report` also writes every case, with what was expected and what was found, and the similarity of each memory found by retrieval, as JSON. `evals/reports/` is ignored by git.

| Score | What it means |
| --- | --- |
| `extraction.precision` | Of the memories found, the share that match an expected one. A match has the same type and holds every word in `must_contain`, ignoring case. |
| `extraction.recall` | Of the expected memories, the share that were found. |
| `retrieval.hit_rate_at_5` | Of the queries that should find something, the share with an expected memory in the first five. |
| `retrieval.mrr` | Mean reciprocal rank: 1 when an expected memory comes first, 0.5 when second, 0 when none is in the first five. |
| `retrieval.precision` | Of the memories found by similarity for the queries that should find something, the share that were expected. |
| `retrieval.false_hit_rate` | Of the queries that should find nothing, the share where similarity found something. Lower is better. |

The `reply_style` memories in `retrieval.json` are stored with `applies_to_every_reply` true, so they come with every query, as in the chat. Every retrieval score looks only at the memories found by similarity.
| `reconcile.accuracy` | Of the cases, the share where the decision, and the memories replaced, are right. |

Every score runs from 0 to 1. The last lines list the cases that did not pass, by name.

With the fake providers, `evals/thresholds.json` holds the lowest score allowed for each, and the highest for the false hit rate. The command exits with code 1 when one is missed, and CI runs it after the tests. The fake providers are rule-based, so they miss cases a real model handles, such as "I moved to Porto". Their limits catch changes, not quality. When a new case lowers a fake score, set the limit again a little below the new score.

With a real provider, set `ERECALL_LLM_PROVIDER=compatible` and its settings, and run the command by hand. It sends each case to the provider, which costs money, and it never fails on the limits: the Result column shows `within` or `outside` the fake limit for information, and the exit code stays 0. Compare the scores before and after a change to a prompt, a model or a threshold. See [ADR 0011](../docs/adr/0011-evaluate-memory-quality-and-trace-without-content.md).

## Logs, traces and metrics

Log lines are JSON on standard error, with `time`, `level`, `logger`, `message`, and `trace_id` when tracing is on. Each request gets one line from the `app.requests` logger with the method, the route template, the status and the duration. Exceptions keep their type and stack frames, but not their message. `setup_logging` in `app/observability/logs.py` sets this up for the app and every command.

Set `ERECALL_OTEL_ENABLED=true` to send traces and metrics with OpenTelemetry over OTLP HTTP to `ERECALL_OTEL_ENDPOINT`. The service name is `erecall-backend`. When it is off, nothing is set up and nothing is sent.

Spans: `chat.reply`, `memory.retrieve`, `memory.extract`, `memory.reconcile`, `embedding.request`, `chat.provider.request` and `chat.provider.stream`, plus the HTTP requests, outgoing HTTP calls and SQL statements from the FastAPI, httpx and SQLAlchemy instrumentations.

| Metric | Type | Attributes |
| --- | --- | --- |
| `erecall.replies` | counter | none |
| `erecall.reply.duration` | histogram, seconds | none |
| `erecall.provider.errors` | counter | `provider` (`chat` or `embedding`), `kind` (`timeout`, `connection`, `status`, `unreadable`, `empty`, `count`, `dimensions` or `other`) |
| `erecall.memories` | counter | `outcome` (`stored`, `skipped` or `replaced`) |
| `erecall.retrieval.memories_used` | histogram | none |
| `erecall.extraction.failures` | counter | `reason` (`error`, `provider_error` or `unreadable_reply`) |

Attributes are counts, durations, decisions, kinds, model names and status codes only. No message text, memory text, prompt, reply or key is recorded. The instrumentations record no headers, no bodies and no SQL parameters, and exception messages are removed from exported spans. `tests/test_observability.py` sends a unique marker through chat, extraction, reconciliation and retrieval, and fails if it shows up in any log record, span or metric.

To see them locally, start the observability profile from the repository root, then the backend with telemetry on:

```bash
docker compose --profile observability up -d
ERECALL_OTEL_ENABLED=true uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open Grafana at http://127.0.0.1:3001, then Dashboards, eRecall. Metrics are sent every 10 seconds. See [infrastructure/README.md](../infrastructure/README.md).

## Check it

```bash
uv sync --locked
uv run ruff check .
uv run ruff format --check .
uv run mypy app
uv run pytest
ERECALL_LLM_PROVIDER=fake uv run python -m app.evals.run --suite all
```

The tests need the database running and `ERECALL_TEST_DATABASE_URL` set. They run the migrations on the test database first and clear its conversation, message, memory and memory vector tables around each test. They never call a real provider. The last command runs the evaluation suites with the fake providers and fails when a score misses its limit. CI runs the same commands on every pull request, with its own PostgreSQL service.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `ERECALL_CORS_ORIGINS` | `http://127.0.0.1:3000` | Comma-separated list of origins allowed to call the API from a browser. |
| `ERECALL_DATABASE_URL` | none, required | Database for the app and the migrations. |
| `ERECALL_TEST_DATABASE_URL` | none, required for tests | Database for the tests. |
| `ERECALL_LOCAL_USER_NAME` | `Local user` | The placeholder display name the first migration gives the local user. While the name is still this value, no name is set. The local user is the first user, found by age, so changing the name never loses it. |
| `ERECALL_LLM_PROVIDER` | `fake` | `fake` or `compatible`. |
| `ERECALL_LLM_BASE_URL` | none | Base URL of a chat completions service. Required for `compatible`. |
| `ERECALL_LLM_API_KEY` | none | Bearer key for that service. Required for `compatible`. |
| `ERECALL_LLM_MODEL` | none | Model name. Required for `compatible`. |
| `ERECALL_LLM_TIMEOUT_SECONDS` | `60` | How long to wait for a reply. |
| `ERECALL_FAKE_STREAM_DELAY_MS` | `15` | Pause in milliseconds, from 0 to 1000, between the words of a streamed reply from the fake provider. |
| `ERECALL_MEMORY_EXTRACTION_ENABLED` | `true` | Set to `false` to stop extracting memories from new messages. |
| `ERECALL_VECTOR_STORE` | `pgvector` | Where memory vectors are kept. Only `pgvector` is supported; any other value stops the backend at startup. |
| `ERECALL_EMBEDDING_MODEL` | none | Embedding model. Required for `compatible`. |
| `ERECALL_RETRIEVAL_LIMIT` | `5` | Most memories found by similarity added to one reply, from 1 to 50. |
| `ERECALL_EVERY_REPLY_LIMIT` | `5` | Most memories marked "applies to every reply" added to one reply, newest first, from 0 to 50. |
| `ERECALL_RETRIEVAL_MIN_SIMILARITY` | `0.20` | Lowest cosine similarity, from -1 to 1, for a memory to be used. |
| `ERECALL_MEMORY_RECONCILE_MIN_SIMILARITY` | `0.6` | Lowest cosine similarity, from -1 to 1, for a stored memory to be compared with a new one. |
| `ERECALL_EVENT_MEMORY_DAYS` | `90` | Days without a change after which the archive command archives an event memory. |
| `ERECALL_OTEL_ENABLED` | `false` | Set to `true` to send traces and metrics with OpenTelemetry. |
| `ERECALL_OTEL_ENDPOINT` | `http://127.0.0.1:4318` | Base URL of the OTLP HTTP receiver. `/v1/traces` and `/v1/metrics` are added to it. |

Environment variables take priority over `backend/.env`. Empty values count as not set.

See [Development workflow](../docs/development.md) for setting up the database and both apps together.
