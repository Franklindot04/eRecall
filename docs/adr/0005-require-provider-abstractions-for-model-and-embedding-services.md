# ADR 0005: Require Provider Abstractions for Language Model and Embedding Services

## Status

Accepted

## Context

eRecall will call external language model and embedding providers. Tying memory logic to one provider would make evaluation, cost control and later provider changes harder.

## Decision

Language model, embedding, extraction and evaluation integrations sit behind provider interfaces that the project owns. Core services depend on those interfaces, not on vendor SDKs.

## Consequences

1. Switching providers touches the adapter, not the memory logic.
2. Tests can use local or fake providers.
3. The interfaces must still expose provider behavior that matters, such as limits, errors and cost.
