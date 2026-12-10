# Repository Structure

The repository is small during the early stages. Each folder shows where work goes, and each one has a README.

## Top-level folders

```text
backend/
frontend/
shared/
tests/
infrastructure/
docs/
.github/
```

## What each folder is for

### 1. `backend/`

The API and backend services, built with Python, FastAPI and Pydantic and managed with uv. See [backend/README.md](../backend/README.md).

### 2. `frontend/`

The client application, built with Next.js, TypeScript and Tailwind CSS. See [frontend/README.md](../frontend/README.md).

### 3. `shared/`

Schemas, API contracts and interface definitions used by more than one part of the system. See [shared/README.md](../shared/README.md).

### 4. `tests/`

Cross-project tests, integration tests and fixtures that do not belong to one runtime. See [tests/README.md](../tests/README.md).

### 5. `infrastructure/`

Container, deployment and observability files. It holds the PostgreSQL init script used by `compose.yaml`, and the Grafana dashboard and provisioning file used by its `observability` profile. Hosting is chosen in Stage 8. See [infrastructure/README.md](../infrastructure/README.md).

### 6. `docs/`

Architecture, development notes, the roadmap and the [Architecture Decision Records](adr/README.md).

### 7. `.github/`

The CI workflow in `workflows/ci.yml`, and issue and pull request templates.

## Top-level files

1. `compose.yaml`: the local PostgreSQL database, with the pgvector extension, for development and tests.
2. `.env.example`: the variables Docker Compose reads from `.env`, with empty values.

## Not in the repository yet

1. Shared schemas and contracts in `shared/`.
2. Container images for the apps and deployment configuration.
3. Qdrant and Redis. Vectors are kept in PostgreSQL with pgvector for now, behind a vector store interface; Qdrant is planned as the next store, tracked in issue #13.
4. Sample credentials or secrets.

The reasons are in [ADR 0002](adr/0002-establish-repository-structure.md), [ADR 0004](adr/0004-document-technology-direction-before-implementation.md) and [ADR 0008](adr/0008-start-with-pgvector-behind-a-vector-store-interface.md).
