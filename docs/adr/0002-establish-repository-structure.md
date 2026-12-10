# ADR 0002: Establish Repository Structure

## Status

Accepted

## Context

eRecall will have a frontend, a backend, shared contracts, tests, infrastructure files and docs. Stage 1 needs to show where each will live, without generating framework scaffolding or empty folders.

## Decision

The repository has these top-level folders: `frontend/`, `backend/`, `shared/`, `tests/`, `infrastructure/`, `docs/` and `.github/`.

For now, each runtime folder holds only a README. Application code, dependency manifests, container files and service configuration are added in the stage that needs them.

## Consequences

1. Contributors can see where each kind of work belongs.
2. No framework scaffolding is added before it is used.
3. Later stages add tooling inside the folder that owns it.
