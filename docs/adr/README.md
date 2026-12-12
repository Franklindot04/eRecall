# Architecture Decision Records

An Architecture Decision Record (ADR) captures one decision that shapes the project, and why it was made.

## Records

1. [ADR 0001: Record Architecture Decisions](0001-record-architecture-decisions.md)
2. [ADR 0002: Establish Repository Structure](0002-establish-repository-structure.md)
3. [ADR 0003: Adopt Layered Memory-First Architecture](0003-adopt-layered-memory-first-architecture.md)
4. [ADR 0004: Document Technology Direction Before Implementation](0004-document-technology-direction-before-implementation.md)
5. [ADR 0005: Require Provider Abstractions for Language Model and Embedding Services](0005-require-provider-abstractions-for-model-and-embedding-services.md)
6. [ADR 0006: Use a Chat Completions Compatible Provider Interface](0006-use-a-chat-completions-compatible-provider-interface.md)
7. [ADR 0007: Store Memories as Records Linked to Source Messages](0007-store-memories-as-records-linked-to-source-messages.md)
8. [ADR 0008: Start with pgvector Behind a Vector Store Interface](0008-start-with-pgvector-behind-a-vector-store-interface.md)
9. [ADR 0009: Mark Drafts with a Fenced Block Chosen by the Model](0009-mark-drafts-with-a-fenced-block-chosen-by-the-model.md)
10. [ADR 0010: Reconcile New Memories and Let Users Control Them](0010-reconcile-new-memories-and-let-users-control-them.md)
11. [ADR 0011: Evaluate Memory Quality and Trace Without Content](0011-evaluate-memory-quality-and-trace-without-content.md)
12. [ADR 0012: Send Reply Preferences with Every Reply](0012-send-reply-preferences-with-every-reply.md)
13. [ADR 0013: Stream Replies with Server-Sent Events](0013-stream-replies-with-server-sent-events.md)
14. [ADR 0014: Hosted Identity Behind an Auth Interface](0014-hosted-identity-behind-an-auth-interface.md)

## Writing a new ADR

1. Use the next free four-digit number and a short kebab-case title, for example `0009-choose-queue-backend.md`.
2. Include four sections: Status, Context, Decision and Consequences.
3. Keep it to one decision.
4. Add it to the list above.

Edit an accepted ADR only to fix a mistake in the record. To change a decision, write a new ADR that supersedes the old one and update the old one's status.
