# ADR 0012: Send Reply Preferences with Every Reply

## Status

Accepted

## Context

Retrieval sends the memories closest in meaning to the new message. That works for facts and likes: "Which tea should I buy?" finds "The user likes green tea." It does not work for preferences about the replies themselves, such as "The user prefers short answers." or "The user wants answers in Portuguese." Such a memory is about how to answer, not about what the message is about, so it shares no meaning with "What is the capital of Canada?" and scores below the cut-off. The user said it once and expects it to hold every time, but similarity alone only sends it when the message happens to mention answers.

Lowering the cut-off would send these memories more often, but it would also send unrelated facts with every reply. ADR 0011 already kept the reply preference in the retrieval evaluation out of the find-nothing check, because it is relevant to any question.

## Decision

1. Each memory has `applies_to_every_reply`, a boolean that is false by default. Migration 0005 adds it as a column that cannot be null.
2. Extraction sets it:
   1. `LanguageModelMemoryExtractor` asks for `"every_reply": true` only on a preference about how the user wants replies: length, tone, format, language, or things to leave out of replies. The instruction gives one example. A missing value, or anything other than JSON `true`, counts as false.
   2. `FakeMemoryExtractor` sets it on preferences about answers or replies, such as "I prefer short answers", "Answer in Portuguese" or "Reply without emojis".
   3. A memory that replaces one with the flag keeps the flag, because it updates the same reply preference.
3. Retrieval first loads the user's active memories with the flag, newest first, at most `ERECALL_EVERY_REPLY_LIMIT` (default 5). It then adds the similarity results, with the usual limit and cut-off, leaving out any memory it already has. The flagged memories come first in the system message. If embedding or search fails, the flagged memories are still sent.
4. The cap keeps the system message short when a user collects many reply preferences. The newest win, since a newer preference is more likely to be the one the user still holds.
5. The user decides in the end. The Memories page has a "Use in every reply" toggle on each memory, saved with `PATCH /memories/{id}`, and an "Every reply" mark when it is on. Turning it on or off does not count as an edit, since the text is unchanged. The chat page shows the same mark in the list of memories used.
6. `memories_used`, the memory list and the export include the flag.
7. The retrieval evaluation stores its reply-style memories with the flag, as the app would. Precision, the hit rate, the mean reciprocal rank and the find-nothing check look only at the memories found by similarity, since flagged memories are sent with every reply by design and say nothing about how well a query was matched.

## Alternatives considered

1. Lowering the similarity cut-off. Rejected: it sends unrelated memories with every reply, and still misses a reply preference that shares no words or meaning with the message.
2. A separate settings page for reply style. Rejected: the user already states these preferences in the chat, and the Memories page already lets them see and change what was kept. A second place would hold the same thing twice.
3. Sending every preference with every reply. Rejected: "The user likes green tea." has nothing to do with most replies.
4. No cap. Rejected: a long list of old preferences would crowd the system message and could contradict each other.

## Consequences

1. Reply preferences hold in every reply once stated, without the user repeating them.
2. Each reply carries up to five more memories. They are short, but they cost a little more with a paid provider.
3. A wrong flag from extraction sends an unrelated memory with every reply until the user turns it off on the Memories page.
4. With more than five flagged memories, the oldest stop being sent. The user can archive the ones they no longer want.
5. Retrieval scores are unchanged for the fake providers: the flagged memory was already left out of the find-nothing check, and it is now left out of the other scores as well.
