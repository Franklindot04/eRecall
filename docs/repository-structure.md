# Repository Structure

The repository is small during Stage 1. Each folder exists to show where later work will go, and each one has a README.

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

The API and backend services. Planned stack: Python, FastAPI and Pydantic. See [backend/README.md](../backend/README.md).

### 2. `frontend/`

The client application. Planned stack: Next.js, TypeScript and Tailwind CSS. See [frontend/README.md](../frontend/README.md).

### 3. `shared/`

Schemas, API contracts and interface definitions used by more than one part of the system. See [shared/README.md](../shared/README.md).

### 4. `tests/`

Cross-project tests, integration tests and fixtures that do not belong to one runtime. See [tests/README.md](../tests/README.md).

### 5. `infrastructure/`

Container, deployment and observability files. Hosting is chosen in Stage 8. See [infrastructure/README.md](../infrastructure/README.md).

### 6. `docs/`

Architecture, development notes, the roadmap and the [Architecture Decision Records](adr/README.md).

### 7. `.github/`

Issue and pull request templates.

## Not in the repository yet

1. Application code.
2. Generated framework scaffolding.
3. Container or deployment configuration.
4. Dependency manifests.
5. Sample credentials or secrets.

The reasons are in [ADR 0002](adr/0002-establish-repository-structure.md) and [ADR 0004](adr/0004-document-technology-direction-before-implementation.md).
