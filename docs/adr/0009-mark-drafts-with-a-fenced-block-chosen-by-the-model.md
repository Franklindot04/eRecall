# ADR 0009: Mark Drafts with a Fenced Block Chosen by the Model

## Status

Accepted

## Context

Issue #17 asks for copy buttons. Many replies hold a piece of text the user will paste somewhere else: an email, a cover letter, a poem, a README. Other replies hold code. The rest are answers and explanations that nobody needs to copy as a block.

A reply is stored as one Markdown string, and only the model knows what the user asked it to write. The page needs a way to tell which part of a reply is a draft, and the user needs a way to say they do not want one.

## Decision

1. The model decides from the request which part of a reply, if any, is meant to be used elsewhere:
   1. A fixed system instruction goes first on every chat request. It asks the model to put only that part in a fenced block with the info string `draft`, or `draft markdown` for Markdown.
   2. The block uses four backticks, so code fences inside a README or a document stay intact.
   3. Answers, facts, explanations, advice and small talk are never drafts, however long. When it is unclear, the model uses no draft block. Code stays in normal fenced blocks with a language.
   4. The instruction is a constant in `backend/app/chat/`, not in the route, and is never stored.
2. The frontend reads the fenced block from the Markdown tree. A `draft` block becomes a draft card that copies plain text, a `draft markdown` block becomes a card that copies the Markdown source, and other fenced blocks become code blocks that copy the code. Draft cards and code blocks always have a Copy button.
3. There is no setting for copy buttons. When the user asks for no copy button, or says they do not want their text in a copy box, the instruction tells the model to write that reply as normal Markdown without a draft block.
4. A lasting preference the user states, such as never wanting drafts in a box, is kept as a normal memory by memory extraction and reaches the model through retrieval, like any other memory.

## Alternatives considered

1. Guessing drafts in the frontend from the shape of the reply, for example any long block quote. This cannot tell an email the user asked for from a long explanation, and it would differ from what the model meant.
2. A structured reply format with separate fields for drafts. It would change the provider interface and the stored messages, and many chat services do not follow such formats reliably.
3. Copy buttons on every reply. They would sit on answers nobody pastes elsewhere and add noise.
4. A stored on/off setting for copy buttons, changed from a switch or by a request in chat. Rejected: a setting is a switch the user has to manage, while the model can follow the request in context like any other instruction.

## Consequences

1. Draft detection is only as good as the model's judgment. A missed draft is still shown as normal Markdown; a false draft only adds a card.
2. Stored replies keep the draft fences, so older replies render the same way later, and a client without draft cards still shows readable Markdown.
3. Each chat request carries a few more tokens for the instruction.
4. There is no extra request, table or endpoint for copy buttons. A request for no copy button costs nothing beyond the reply itself.
5. Whether a later reply honours an earlier request depends on that request being in the conversation or in a retrieved memory.
