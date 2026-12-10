# Development Workflow

This page covers how to run and check eRecall locally. Tooling is added only when there is code for it to check.

## Local development

The backend and the frontend run as two separate processes on 127.0.0.1:

| App | Folder | Address |
| --- | --- | --- |
| Backend API | `backend/` | http://127.0.0.1:8000 |
| Frontend | `frontend/` | http://127.0.0.1:3000 |

### Requirements

1. [uv](https://docs.astral.sh/uv/) for the backend. It installs Python 3.14 when needed.
2. Node.js 26 and npm for the frontend. `frontend/.nvmrc` holds the version for nvm.

### Backend

```bash
cd backend
uv sync
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Open http://127.0.0.1:8000/health. It returns `{"status": "ok"}`.

### Frontend

In a second terminal:

```bash
cd frontend
npm ci
npm run dev
```

Open http://127.0.0.1:3000. The page shows `Backend: ok` when the backend is running and `Backend: unreachable` when it is not.

### Environment variables

| Variable | App | Default | Purpose |
| --- | --- | --- | --- |
| `ERECALL_CORS_ORIGINS` | Backend | `http://127.0.0.1:3000` | Comma-separated list of browser origins allowed to call the API. |
| `NEXT_PUBLIC_API_URL` | Frontend | `http://127.0.0.1:8000` | Base URL of the backend API. Read at build time. |

If you change the frontend port or address, add the new origin to `ERECALL_CORS_ORIGINS`.

## Checks

Run these before opening a pull request. CI runs the same commands in two jobs, `backend` and `frontend`, on every pull request and on every push to `main`. See `.github/workflows/ci.yml`.

Backend, from `backend/`:

```bash
uv sync --locked
uv run ruff check .
uv run ruff format --check .
uv run mypy app
uv run pytest
```

1. ruff lints and formats the code, with a line length of 100.
2. mypy checks `app/` in strict mode.
3. pytest runs the tests in `backend/tests/`.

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
3. Add a `.env.example` with placeholder values only when code needs it.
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
