# ADR 0004: Document Technology Direction Before Implementation

## Status

Accepted

The vector storage direction is refined by [ADR 0008](0008-start-with-pgvector-behind-a-vector-store-interface.md).

## Context

eRecall has a planned stack: Next.js, TypeScript, Tailwind CSS, Python, FastAPI, Pydantic, PostgreSQL, Qdrant, Redis, Docker, GitHub Actions, OpenTelemetry, Prometheus and Grafana.

Stage 1 has no application code. Installing frameworks or configuring services now would add dependencies that nothing uses or tests.

## Decision

Stage 1 writes the planned stack down but does not install, configure or wire up any of it.

Each tool or dependency is added in the stage where working code first needs it.

## Consequences

1. The repository shows the planned direction without claiming the code exists.
2. Later stages can change a choice once the requirements are clearer.
3. The Stage 1 repository stays small and easy to review.
