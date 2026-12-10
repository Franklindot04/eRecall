# ADR 0003: Adopt Layered Memory-First Architecture

## Status

Accepted

## Context

eRecall is built around persistent, user-controlled memory. It needs conversation handling, extraction, retrieval, upkeep, storage, provider calls, observability, security and evaluation. Putting all of that in one component would make it hard to test and change.

## Decision

eRecall uses these layers:

```text
Client / Frontend
        |
API / Application Layer
        |
Core Services
        |
Memory System
        |
Persistence / Retrieval Infrastructure
        |
External Providers
```

Layers talk through explicit interfaces. Provider clients and storage drivers stay out of core domain logic.

## Consequences

1. Memory behavior can be tested and changed apart from the client and the providers.
2. Providers and infrastructure can be swapped with less rework.
3. Interfaces between layers need their own contract docs once they are public.
