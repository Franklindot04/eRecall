# ADR 0007: Store Memories as Records Linked to Source Messages

## Status

Accepted

## Context

Stage 4 starts the memory system. eRecall needs to pull things worth keeping out of user messages and store them so that later stages can retrieve, show, correct and delete them. [ADR 0003](0003-adopt-layered-memory-first-architecture.md) says memories are explicit records the project owns, not text hidden inside prompts.

Extraction may call a language model. That call is slow, can fail, and can return text that does not match the requested shape. The chat must keep working when any of this happens.

## Decision

1. Memories live in their own PostgreSQL table, `memories`, with these fields:
   1. `id`: a UUID, like every other table.
   2. `user_id`: the owner. Lists and duplicate checks are per user, so this is stored directly instead of being found through the message and conversation each time.
   3. `source_message_id`: the user message the memory came from. Required.
   4. `type`: one of `fact`, `preference`, `event` or `goal`, enforced by a check constraint. Later stages can treat each kind differently, for example letting events expire.
   5. `content`: one short sentence about the user, 1 to 500 characters, enforced by a check constraint.
   6. `confidence`: a number from 0 to 1, enforced by a check constraint. Retrieval and review can use it to rank or filter.
   7. `status`: `active` or `archived`, default `active`, enforced by a check constraint. Archiving hides a memory without losing where it came from.
   8. `created_at` and `updated_at`.
2. Indexes cover the two common reads: `(user_id, status)` for listing a user's active memories, and `source_message_id` for finding the memories of a message.
3. Every memory links to its source message. The user can see why eRecall remembers something, and the conversation it came from is one join away.
4. Both foreign keys cascade on delete. Deleting a user, a conversation or a message removes the memories that came from it, in the database itself, so no memory outlives its source.
5. Extraction runs after the reply is stored, as a FastAPI background task with its own database session. The response does not wait for it and does not change if it fails. If the provider fails and the API returns 502, extraction is not scheduled. Errors are logged with the message id and the error type only, never with message text or memory content.
6. Extraction sits behind a `MemoryExtractor` protocol. `FakeMemoryExtractor` matches fixed first-person patterns with no network call and is used with the fake chat provider. `LanguageModelMemoryExtractor` asks the chat provider for a JSON object and is used otherwise. `ERECALL_MEMORY_EXTRACTION_ENABLED` turns extraction off.
7. Language model output is checked item by item with Pydantic. Code fences are stripped. An item with an unknown type, empty or too long content, or a confidence outside 0 to 1 is dropped, not repaired. A reply that is not the expected JSON gives no memories. At most 5 items are kept per message.
8. A candidate whose content matches an active memory of the same user, ignoring case and surrounding spaces, is not stored again.

## Consequences

1. Memories can be listed, filtered by conversation and traced to their source with plain SQL.
2. Deleting a conversation is enough to forget what was learned from it.
3. A slow or failing language model never slows down or breaks the chat. The cost is that a memory appears a moment after the reply, and a failed extraction is not retried.
4. Dropping bad items means some real memories are lost when the model makes a mistake. Repairing output would mean guessing what the model meant, and a wrong guess stored as a memory is worse than a missing one.
5. Background tasks run in the API process. If the process stops before a task runs, that extraction is lost. A job queue can replace this when a stage needs retries.
6. The duplicate check is an exact match. Two memories that say the same thing in different words are both kept until upkeep in Stage 6 merges them. Two extractions for the same user running at the same moment could, rarely, both store the same content.
