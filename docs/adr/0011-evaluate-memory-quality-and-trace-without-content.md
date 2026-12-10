# ADR 0011: Evaluate Memory Quality and Trace Without Content

## Status

Accepted

## Context

eRecall now extracts memories, reconciles them with what is stored, and retrieves them for each reply. The unit tests check that each step works as written, but not how well it does its job: whether the right memories are found in a message, whether the right ones come back for a question, and whether a change of situation archives the old memory. A change to a rule, a prompt or a threshold can make any of these worse without breaking a test.

There was also no way to see what the backend does while it runs: how long replies take, how often a provider fails, and how many memories are stored, skipped or replaced. The plain text log lines could not be searched or joined to a request.

Every one of these signals sits next to private text: what the user wrote, what was kept about them, and what the provider replied.

## Decision

1. Three evaluation suites live in `backend/evals/` (data) and `backend/app/evals/` (code), run with `uv run python -m app.evals.run --suite extraction|retrieval|reconcile|all`:
   1. Extraction runs the extractor on user messages, some with recent messages before them, and measures precision and recall. A found memory matches an expected one when the type is the same and its text holds every listed word, ignoring case. At least six cases expect nothing: questions, small talk, one-off requests and requests about the app.
   2. Retrieval stores a set of memories for one user and runs queries through the same retrieval code as the chat. It measures the hit rate at 5 and the mean reciprocal rank for queries that should find something, and the false hit rate for queries that should find nothing. It also measures precision, the share of the memories found for queries that expect something that were expected, and lets a query that should find nothing still pass when it finds only memories about how to reply, such as "The user prefers short answers.", because those are relevant to any question.
   3. Reconcile stores a user's existing memories, then puts a new candidate and the message it came from through the same steps as the app: the exact-text check, the similarity search and the reconciler. It measures how often the decision, and the memories replaced, are right.
2. All evaluation data is made up. No real person, company or conversation is used, so the files can be read, shared and changed by anyone, and a report can never expose a real user.
3. Retrieval and reconcile run against the test database under a temporary user that is deleted at the end, with everything it owns. The command prints case names and scores only. `--report` writes the per-case results to a file in `backend/evals/reports/`, which git ignores.
4. Scores with the fake providers are a regression gate. `backend/evals/thresholds.json` holds a limit a little below each score they reach. With `ERECALL_LLM_PROVIDER=fake`, the command exits with code 1 when a score misses its limit, and CI runs the full suite after the tests. The fake providers are rule-based and offline, so their scores only move when the code moves.
5. Scores with a real provider are run by hand. They cost money, need a key, and change with the model, so they are not a CI gate. They are the measure to compare before and after a change to a prompt, a model or a threshold.
6. Traces and metrics use OpenTelemetry, sent over OTLP HTTP when `ERECALL_OTEL_ENABLED` is true and to `ERECALL_OTEL_ENDPOINT`. When it is false, nothing is set up and nothing is sent. The service name is `erecall-backend`. Spans cover the chat reply, retrieval, extraction, reconciliation, embedding calls and chat provider calls. HTTP requests, outgoing HTTP calls and SQL statements are traced by the standard instrumentations.
7. Metrics count replies sent, provider errors by provider and kind, memories stored, skipped and replaced, and extraction failures by reason. Histograms record the reply latency and the memories used per reply.
8. Backend logs are JSON lines with time, level, logger, message, and the trace id when a span is open. One function sets them up for the app and every command. Each request gets one line with the route template, status and duration.
9. For local work, one `grafana/otel-lgtm` container, in the `observability` profile of `compose.yaml`, receives traces and metrics and serves Grafana on 127.0.0.1:3001 with an eRecall dashboard provisioned from `infrastructure/grafana/`.
10. Telemetry and logs never hold message text, memory text, prompts, replies or keys:
    1. Span and metric attributes are counts, durations, decisions, kinds, model names and status codes.
    2. The instrumentations record no headers, no request or response bodies and no SQL parameters. SQL is recorded as statement text with placeholders.
    3. Exception messages are removed from exported spans, and log lines keep an exception's type and frames but not its message, because an exception message can hold the text of a row.
    4. Log messages hold ids, counts and error types only.
    5. A test sends a message holding a unique marker through chat, extraction, reconciliation and retrieval, and fails if the marker appears in any log record, span or metric.

## Alternatives considered

1. Evaluating on copies of real conversations. Rejected: the data would be private, could not be kept in the repository, and would tie the suites to one person's way of writing.
2. Gating CI on real-provider scores. Rejected: each run costs money, needs a secret in CI, and fails when the model changes rather than when the code does.
3. Scoring extraction by comparing whole sentences or by asking a model to grade. Rejected: exact sentences fail on harmless wording changes, and a grading model adds cost and its own errors. Required words and a type are simple to read and to check.
4. A vendor's own tracing library. Rejected: OpenTelemetry is an open standard with instrumentations for FastAPI, httpx and SQLAlchemy, and any backend that reads OTLP can receive the data.
5. Separate containers for Grafana, Prometheus, Tempo and a collector. Rejected for local work: one container gives traces, metrics and dashboards with one service to start and stop. The choice for a hosted setup is made with the hosting decision.
6. Recording prompts and replies on spans to make debugging easier. Rejected: they are the most private data in the system, and a trace store is not where users would expect them to be kept.

## Consequences

1. A change that makes extraction, retrieval or reconciliation worse with the fake providers fails CI, even when every unit test passes.
2. The fake providers miss cases a real model gets right, such as "I moved to Porto", so their scores are lower than a real provider's. The limits measure change, not quality.
3. Adding a case can lower a fake score below its limit. The limit is then set again from the new score, in the same pull request, with the reason given.
4. Debugging from telemetry alone shows where time and errors go, but not what was said. Reproducing a content problem needs the user's data from the app itself, or a made-up case added to the suites.
5. Telemetry is off by default, so a local run without the observability container sends nothing and logs no errors about it.
6. Retrieval settings are chosen from evaluation scores, as the 0.20 cut-off for `ERECALL_RETRIEVAL_MIN_SIMILARITY` was.
