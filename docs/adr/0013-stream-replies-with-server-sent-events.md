# ADR 0013: Stream Replies with Server-Sent Events

## Status

Accepted

## Context

A reply came back only once the provider had written all of it. A long reply, such as a draft letter or a README, left the user looking at the thinking dots for many seconds, with no way to see where it was going and no way to stop it. Chat completions services can send a reply in pieces as it is written, so the wait is only for the first piece.

The chat sends the message with a POST, and the reply depends on the stored conversation, the memories retrieved for it and the instruction. Whatever carries the pieces must keep those steps, and must say what was stored when the reply ends early or fails.

## Decision

1. `ChatProvider` gets a `stream` method that returns a `ChatStream`: an async iterator of text pieces, with the name of the model writing it. `CompatibleChatProvider` asks for `"stream": true` and reads the `data:` lines the service sends until `data: [DONE]`. `FakeChatProvider` sends its reply one word at a time with a pause set by `ERECALL_FAKE_STREAM_DELAY_MS`, 15 ms by default and 0 in the tests.
2. Two endpoints, `POST /conversations/{id}/messages/stream` and `POST /conversations/{id}/reply/stream`, answer with server-sent events: `start` with the stored user message, `memories` with the memories used, `delta` with each piece, then `done` with the stored reply or `error` with a short message and `user_message_kept`. Checks that fail before the reply starts, such as 404, 409 and 422, come back as normal JSON responses.
3. The streamed reply uses the same steps as the reply that is not streamed: retrieval with every-reply memories, the draft instruction with the name line, `updated_at`, the `chat.reply` span and the reply metrics. The endpoints without `/stream` stay as they were.
4. The reply is written by a task of its own, with its own database session, not by the code that sends the response. When the client goes away, the response ends and tells the task to stop; the task then stores the text written so far.
5. A reply stopped before its end is stored with `messages.stopped` true, added by migration 0006 with false as the default. Memories are not taken from its message, since the user cut the exchange short. A reply stopped before its first piece is not stored, and the message stays without a reply.
6. A provider failure partway through stores nothing for the reply, as a failure before the first piece already did, and sends `error`. The user message is kept, so Retry asks for the reply alone.
7. The frontend reads the events with `fetch` and a stream reader, because `EventSource` can only send GET requests. An `AbortController` behind the Stop button ends the request. The growing reply is drawn with the same Markdown, draft cards and code blocks as a stored one, is left out of what screen readers read while it grows, and the stored reply that replaces it is announced once.

## Alternatives considered

1. WebSockets. Rejected: the chat sends one message and gets one reply, so a connection that both sides write to adds set-up and reconnection work with nothing to gain. Server-sent events are plain HTTP responses that pass through the same CORS, logging and tracing as every other route.
2. `EventSource` in the browser. Rejected: it cannot send a POST with a body, and the message must not go in the address.
3. Writing the reply in the response's own code. Rejected: when the client goes away, that code is cancelled at once, which would make storing the partial reply depend on work done while being cancelled. A task of its own finishes the store whatever the connection does.
4. Storing nothing when the user stops. Rejected: what was written is what the user saw and chose to keep, and losing it after a reload would be surprising.
5. Keeping the pieces written before a provider failure. Rejected: a reply cut off by an error is not one the user chose to stop, and keeping it would hide that it failed.

## Consequences

1. Replies start to show as soon as the first piece arrives, and the user can stop a reply that is going the wrong way.
2. A stopped reply is part of the conversation the provider sees next time, marked on the page with "Stopped".
3. Memories are never taken from a message whose reply was stopped. The user can say it again if it mattered.
4. There are two ways to ask for a reply. The streamed one is what the chat page uses; the other stays for scripts and other clients that want the whole reply at once.
5. A reply task can outlive its request. The app keeps a set of these tasks and gives them a short while to finish when it shuts down.
