# Backend

This folder holds the eRecall API, built with Python, FastAPI and Pydantic.

Right now it has one endpoint, `GET /health`, which returns `{"status": "ok"}`.

## What is here

1. `app/main.py`: creates the FastAPI app, adds CORS and defines `/health`.
2. `app/config.py`: reads settings from environment variables with pydantic-settings.
3. `tests/`: tests for the health endpoint and CORS.
4. `pyproject.toml`: dependencies and the ruff, mypy and pytest settings.
5. `uv.lock`: the locked dependency versions.
6. `.python-version`: the Python version, 3.14.

## Requirements

1. [uv](https://docs.astral.sh/uv/). It installs Python 3.14 if it is missing.

## Run it

```bash
uv sync
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

The API listens on http://127.0.0.1:8000. Try http://127.0.0.1:8000/health.

## Check it

```bash
uv sync --locked
uv run ruff check .
uv run ruff format --check .
uv run mypy app
uv run pytest
```

CI runs the same commands on every pull request.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `ERECALL_CORS_ORIGINS` | `http://127.0.0.1:3000` | Comma-separated list of origins allowed to call the API from a browser. |

See [Development workflow](../docs/development.md) for setting up both apps together.
