# ADR 0001: Record Architecture Decisions

## Status

Accepted

## Context

eRecall will make long-lived choices about memory, storage, providers, security, evaluation and deployment. Without a written record, later contributors have to guess why those choices were made.

## Decision

Decisions that affect architecture, boundaries, dependencies, operations, security or the contributor workflow are recorded as ADRs in `docs/adr/`.

Each ADR has four sections: Status, Context, Decision and Consequences.

## Consequences

1. Contributors can read why a decision was made.
2. A later ADR can replace an earlier one without rewriting history.
3. Small implementation details stay out of the ADR log.
