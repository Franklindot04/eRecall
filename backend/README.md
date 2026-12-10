# Backend

This folder holds the eRecall API, built with Python, FastAPI and Pydantic. It stores conversations, messages and memories in PostgreSQL, gets replies from a chat provider, and extracts memories from user messages.

## Endpoints

| Method and path | What it does |
| --- | --- |
| `GET /health` | Returns `{"status": "ok"}`. |
| `POST /conversations` | Creates a conversation for the local user. Body: `{"title": "..."}`, optional. |
| `GET /conversations` | Lists conversations, newest first. |
| `GET /conversations/{id}` | Returns one conversation with its messages, oldest first. 404 if it does not exist. |
| `POST /conversations/{id}/messages` | Body: `{"content": "..."}`, 1 to 8000 characters. Stores the user message, sends the whole conversation to the provider, stores the reply and returns both. Returns 502 with a plain message if the provider fails; the user message is kept. After a successful reply, memory extraction for the user message runs in the background. |
| `GET /memories` | Lists the local user's active memories, newest first, with `id`, `type`, `content`, `confidence`, `status`, `created_at`, `source_message_id` and `conversation_id`. Optional query parameter `conversation_id` limits the list to one conversation. |

A conversation without a title takes the start of its first message as its title.

## What is here

1. `app/main.py`: builds the FastAPI app, the database engine, the chat provider and CORS.
2. `app/config.py`: reads settings from environment variables and `backend/.env` with pydantic-settings.
3. `app/dependencies.py`: request dependencies shared by the routes.
4. `app/conversations.py`: the conversation routes.
5. `app/memories.py`: the memory routes.
6. `app/schemas.py`: request and response models.
7. `app/db/`: SQLAlchemy models for users, conversations, messages and memories, and the session factory.
8. `app/providers/`: the `ChatProvider` protocol, `FakeChatProvider` and `CompatibleChatProvider`.
9. `app/memory/`: the `MemoryExtractor` protocol, `FakeMemoryExtractor`, `LanguageModelMemoryExtractor` and the service that stores extracted memories.
10. `migrations/` and `alembic.ini`: database migrations.
11. `tests/`: tests for the API, the providers, memory extraction, health and CORS.
12. `pyproject.toml`: dependencies and the ruff, mypy and pytest settings.
13. `uv.lock`: the locked dependency versions.
14. `.python-version`: the Python version, 3.14.
15. `.env.example`: every backend variable, with empty values.

## Requirements

1. [uv](https://docs.astral.sh/uv/). It installs Python 3.14 if it is missing.
2. The PostgreSQL database from `compose.yaml` at the repository root.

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

With the fake provider, sentences such as "Remember that I like green tea", "My name is Ada" or "I want to learn to swim" produce memories. Send one and list the memories:

```bash
curl -s -X POST http://127.0.0.1:8000/conversations
curl -s -X POST http://127.0.0.1:8000/conversations/<conversation id>/messages -H "Content-Type: application/json" -d '{"content": "Remember that I like green tea"}'
curl -s http://127.0.0.1:8000/memories
```

The last call returns a `preference` memory with the content "The user likes green tea." and the id of the message it came from. Add `?conversation_id=<conversation id>` to see only one conversation's memories.

## Check it

```bash
uv sync --locked
uv run ruff check .
uv run ruff format --check .
uv run mypy app
uv run pytest
```

The tests need the database running and `ERECALL_TEST_DATABASE_URL` set. They run the migrations on the test database first and clear its conversation, message and memory tables around each test. They never call a real provider. CI runs the same commands on every pull request, with its own PostgreSQL service.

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

Environment variables take priority over `backend/.env`. Empty values count as not set.

See [Development workflow](../docs/development.md) for setting up the database and both apps together.
