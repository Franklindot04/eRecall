# ADR 0010: Reconcile New Memories and Let Users Control Them

## Status

Accepted

## Context

Memory extraction stores a new record each time a user message holds something worth keeping. Over time the same thing gets said in different words, and some things change: a new job, a new favourite food, a finished trip. The exact-text duplicate check catches only identical sentences. Without more upkeep, retrieval sends the model repeats and out-of-date memories side by side.

Users also had no way to see, correct or remove what was kept about them, or to take a copy of it.

## Decision

1. Each extracted candidate is compared with what is already stored, in this order:
   1. A candidate whose text matches an active memory of the same user, ignoring case and surrounding spaces, is skipped, as before.
   2. The candidate is embedded and the vector store is searched for the user's three most similar active memories at or above `ERECALL_MEMORY_RECONCILE_MIN_SIMILARITY` (default 0.6).
   3. A `MemoryReconciler` returns one decision: keep (store the new memory), skip (it repeats an existing one) or replace (store the new memory and archive the existing ones it updates or contradicts). The reconciler also sees the user's message, so it can tell when an existing memory is no longer true.
   4. The reconciler follows `ERECALL_LLM_PROVIDER`. `FakeMemoryReconciler` skips when an existing memory of the same type has a similarity of 0.9 or more. Otherwise, when the user's message holds a clear ending phrase such as "stopped", "no longer", "quit" or "don't ... anymore", it replaces the existing memories with a similarity of 0.6 or more. Otherwise it keeps. `LanguageModelMemoryReconciler` sends the user's message, cut to 1000 characters, the new memory and the existing memories numbered from 1, and asks the chat provider for `{"decision": ..., "replace": [...]}`. It replaces when the new memory updates or contradicts one about the same thing, or when the message says an existing memory is no longer true, for example because the user stopped, moved, changed or finished something.
   5. Any error, invalid reply or out-of-range number keeps the new memory. Logs hold ids and error types only.
2. Replace archives the old memory instead of deleting it. The vector store gets the archived status too, so retrieval stops using it.
3. Event memories expire. A command archives active event memories whose `updated_at` is older than `ERECALL_EVENT_MEMORY_DAYS` (default 90). Facts, preferences and goals never expire.
4. A change to a memory's content or type by the user sets `edited` to true and confidence to 1.0. Edited memories never expire.
5. Users control their memories through the API and a Memories page: list by status, edit content and type, archive, restore, delete, and export. Deleting a conversation deletes its memories and their vectors.
6. The export is a JSON file of every memory, active and archived, with its source message and conversation. Vectors are not included.

## Alternatives considered

1. Deleting replaced memories. Rejected: a wrong replace would lose what the user said with no way back, and the user can still delete an archived memory by hand.
2. Expiring every type after a time. Rejected: a name, a dislike or a long-term goal does not become less true with age, while "the user is moving house next week" does.
3. Merging the new memory into the old one. Rejected for now: it needs the model to rewrite stored text, which is harder to check than a choice between three decisions.
4. Exporting vectors. Rejected: they are large, tied to one embedding model, and can be rebuilt from the text with the reindex command.

## Consequences

1. With the compatible provider, each candidate that has similar memories costs one more chat request.
2. A wrong skip loses a new memory, and a wrong replace archives an old one. Both are visible on the Memories page, where an archived memory can be restored.
3. An event that is still true after 90 days is archived unless the user edits or restores it. Restoring sets a new `updated_at`, so it gets another full period.
4. The user's own words always win: edited memories are marked, trusted fully and never expired.
5. The export can be read without eRecall, and moving it into another copy of eRecall needs only the text.
