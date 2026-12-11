# Roadmap

eRecall is built in eight stages. Each stage has its own issue with the `stage` label. Stages have no dates; each one starts when the one before it is done.

## Stage 1: Repository foundation

Set up the repository layout, contribution rules, security policy and license. Write down the planned architecture and the first decision records. No application code is part of this stage.

## Stage 2: Application skeleton

Add a minimal backend and frontend that start locally and talk to each other. Add formatting, linting, type checks and a first set of tests, and run them in CI.

## Stage 3: Conversations

Let a user chat with a language model through a provider interface. Store conversations and messages so they survive a restart.

## Stage 4: Memory extraction and storage

Pull candidate memories out of conversations and store them as structured records. Each record keeps its type, its source conversation and its lifecycle state.

## Stage 5: Memory retrieval

Embed memory records and search them by meaning. Add the most relevant memories to the context of each new conversation turn. Vectors are kept in PostgreSQL with pgvector, behind a vector store interface, with Qdrant planned as the next store (issue #13).

## Stage 6: Memory controls and upkeep

Let users see, correct, export and delete what eRecall remembers. Merge duplicates, settle conflicting memories and retire stale ones.

## Stage 7: Evaluation and observability

Build repeatable tests for extraction quality and retrieval relevance. Add traces, metrics and structured logs around the main workflows.

## Stage 8: Deployment and v1.0.0

Package the services for a repeatable deployment and choose where to host them. Tag v1.0.0 once the full memory flow works and is documented.

## After v1

Each item has its own issue.

1. Public API with access keys (issue #22).
2. Image creation in chat (issue #23).
3. Fine-tune a model on a user's own data (issue #24).
4. Paid plan with billing (issue #25).
5. Installable web app (issue #28).
6. Mobile apps for iPhone, iPad and Android (issue #29).
7. Desktop apps for Mac and Windows (issue #30).
