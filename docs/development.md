# Development Workflow

This page covers how to run and check eRecall locally. Tooling is added only when there is code for it to check.

## Local development

eRecall runs as three local pieces, all on 127.0.0.1:

| Piece | Folder | Address |
| --- | --- | --- |
| PostgreSQL database | `compose.yaml` | 127.0.0.1:5432 |
| Backend API | `backend/` | http://127.0.0.1:8000 |
| Frontend | `frontend/` | http://127.0.0.1:3000 |
| Grafana, optional | `compose.yaml`, `observability` profile | http://127.0.0.1:3001 |

### Requirements

1. Docker with Docker Compose, for the database.
2. [uv](https://docs.astral.sh/uv/) for the backend. It installs Python 3.14 when needed.
3. Node.js 26 and npm for the frontend. `frontend/.nvmrc` holds the version for nvm.

### 1. Create the .env files

Three files hold local settings and secrets. All are ignored by git.

```bash
cp .env.example .env
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

1. In `.env`, set `ERECALL_DB_PASSWORD` to a password of your choice. Docker Compose reads it when it creates the database.
2. In `backend/.env`, set `ERECALL_DATABASE_URL` and `ERECALL_TEST_DATABASE_URL` with the same password:

```text
ERECALL_DATABASE_URL=postgresql+asyncpg://erecall:<password>@127.0.0.1:5432/erecall
ERECALL_TEST_DATABASE_URL=postgresql+asyncpg://erecall:<password>@127.0.0.1:5432/erecall_test
```

Leave a value empty to use its default. Environment variables take priority over `backend/.env`. With every sign-in value left empty, both apps use the fake sign-in provider, which is enough for local work; see [Accounts and guests](#accounts-and-guests) to use a Supabase project.

### 2. Start the database

```bash
docker compose up -d db
docker compose ps
```

Wait until the `db` service shows `healthy`. The image is `pgvector/pgvector:pg18`, PostgreSQL 18 with the pgvector extension. The first start creates two databases: `erecall` for the app and `erecall_test` for the tests. The data lives in the `erecall-db-data` volume, so it survives restarts.

The test database is created by `infrastructure/postgres/init/01-create-test-database.sql`, which only runs when the volume is new. To start over with empty databases, run `docker compose down -v` and start again. This deletes all local data.

### 3. Run the migrations

```bash
cd backend
uv sync
uv run alembic upgrade head
```

The first migration creates the `users`, `conversations` and `messages` tables and adds one user named "Local user", the local user, who owned every conversation before there were accounts. The second migration creates the `memories` table. The third creates the `vector` extension and the `memory_embeddings` table. The fourth adds `memories.edited`, which is true once you change a memory's text or type. The fifth adds `memories.applies_to_every_reply`, false by default, for memories sent with every reply. The sixth adds `messages.stopped`, false by default, set on a streamed reply that was stopped before it was finished. The seventh adds `auth_subject`, `email`, `is_guest`, `guest_token_hash` and `last_seen_at` to `users`, for accounts and guests; existing rows keep their values.

If you already had memories before the third migration, give them vectors once:

```bash
uv run python -m app.embeddings.reindex --missing-only
```

### 4. Start the backend

```bash
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Open http://127.0.0.1:8000/health. It returns `{"status": "ok"}`. The backend stops at startup with a clear message if `ERECALL_DATABASE_URL` is missing, if the compatible provider is chosen without its settings, or if `ERECALL_VECTOR_STORE` names a store that does not exist.

### 5. Start the frontend

In a second terminal:

```bash
cd frontend
npm ci
npm run dev
```

Open http://127.0.0.1:3000. With nobody signed in, it opens the sign-in page; with the fake provider, sign in with any made-up email, such as sam@example.com, and a password of at least 8 characters, or continue as a guest. The app fills the window, with the sidebar flush on the left. The sidebar has a "New chat" button, Chat and Memories, the most recent conversations, as many as fit in about half of its height, at least 5 and at most 8, a "View more" button, and the account row at the bottom with your name or your email, the email under it and an "Upgrade" pill marked Soon; a guest sees "Guest" and a Sign in button. From 768 px up the collapse button turns the sidebar into a 64 px icon strip; the choice is kept in browser storage. "View more" and the search button open a dialog with every conversation, grouped as Today, Yesterday, Previous 7 days and Older by their last message, with a search box for titles; below 768 px it is a full-screen sheet. "New chat" and Home in the top bar open a draft, the home screen, that is kept only in the page; it is saved, and added to the list, when its first message is sent. Press Enter to send and Shift+Enter for a new line. Replies are streamed: they grow on the page as they are written, and a Stop button keeps what was written so far. Replies are shown as Markdown, with headings, lists, code, tables and links; your own messages are shown as plain text. When a reply used stored memories, a "Used N memories" chip under it opens a panel that lists them. If a reply fails, a Retry button asks again. When the backend kept your message, Retry asks only for the reply, with `POST /conversations/{id}/reply/stream`, so the message is stored once; when the backend could not be reached, Retry sends the message. Each conversation's menu has Delete; it asks for confirmation in place and deletes the memories from that conversation too. Deleting the open conversation returns to a draft. A link to `/?conversation=<id>` opens that conversation. A dot in the top bar is green when the backend answers and red when it does not. The top bar has Home, Memories and Help. The home screen greets you by the time of day on your computer, with your name once you set it under "Your name" in Settings; until then it says "Welcome back" and offers an "Add your name" link. The name is kept on your user with `GET /profile` and `PATCH /profile`, and the account button shows its initials. Settings, a list of pages drawn from `frontend/src/lib/settings-items.ts` where items not built yet show "Soon" and pages can hold pages, opens from the account row, directly above it, and takes at most a quarter of the sidebar's height; while it is open the Features links step aside and the recent list may show more rows, with a gap of at least 16 px above the panel. Escape, the account row or a click outside closes it. Below 768 px it covers the whole screen. The avatar on the strip, and the account button's menu while the sidebar is collapsed and on phones, open the sidebar with Settings already open. Drafts the reply was asked to write, such as an email or a README, appear as cards with a Copy button, and code blocks show their language and a Copy button. See [frontend/README.md](../frontend/README.md) for the layout, themes and Settings, including how to switch a Settings item on, and [Draft blocks and copy buttons](#draft-blocks-and-copy-buttons).

### Accounts and guests

Every route but `/health` and `POST /auth/guest` needs a token, and each user sees only their own conversations and memories. Guests can chat without memories, up to `ERECALL_GUEST_DAILY_MESSAGES` messages in any 24 hours, and are removed after `ERECALL_GUEST_RETENTION_HOURS`. See [backend/README.md](../backend/README.md#accounts-and-guests), [frontend/README.md](../frontend/README.md#signing-in) and [ADR 0014](adr/0014-hosted-identity-behind-an-auth-interface.md).

The fake provider is the default on both sides and needs nothing set. It accepts any made-up email and must never be used anywhere but your own computer.

#### Setting up a Supabase project for local work

1. Create a project at supabase.com. Note its project URL, `https://<project>.supabase.co`.
2. Signing keys: in Project Settings, JWT Keys, make sure the project signs access tokens with an asymmetric key (ECC P-256 or RSA). The backend accepts only ES256, RS256 and EdDSA and reads the public keys from `https://<project>.supabase.co/auth/v1/.well-known/jwks.json`. A project still on the legacy shared secret must move to signing keys first. No secret is needed anywhere.
3. URL configuration: in Authentication, URL Configuration, set the Site URL to `http://127.0.0.1:3000` and add `http://127.0.0.1:3000/**` to the redirect URLs, so email links and GitHub or Google sign-in come back to the sign-in page, which then returns to the page you came from.
4. Email provider: in Authentication, Sign In / Providers, turn on Email. Keep "Confirm email" on: until the link is opened, sign-in shows "Confirm your email first". "Email me a link" uses the same provider.
5. GitHub provider: create an OAuth app in your GitHub developer settings with the callback URL that Supabase shows on the GitHub provider page (`https://<project>.supabase.co/auth/v1/callback`), then paste its client id and client secret into that page in Supabase and turn it on. The client secret stays in Supabase.
6. Google, optional: set it up the same way in Supabase, then set `NEXT_PUBLIC_AUTH_GOOGLE=true`.
7. Which values go where:

| Value | File | Variable |
| --- | --- | --- |
| `supabase` | `backend/.env` | `ERECALL_AUTH_PROVIDER` |
| `https://<project>.supabase.co/auth/v1` | `backend/.env` | `ERECALL_AUTH_ISSUER` |
| `authenticated` (or leave empty) | `backend/.env` | `ERECALL_AUTH_AUDIENCE` |
| `supabase` | `frontend/.env.local` | `NEXT_PUBLIC_AUTH_PROVIDER` |
| `https://<project>.supabase.co` | `frontend/.env.local` | `NEXT_PUBLIC_SUPABASE_URL` |
| The publishable key, from Project Settings, API Keys | `frontend/.env.local` | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |

Never put a secret key or the service role key in either file: the frontend values are sent to every browser, and the backend needs none. Rebuild the frontend after changing a `NEXT_PUBLIC_` value. To keep the data you made before accounts, set `ERECALL_CLAIM_LOCAL_DATA=true` before your first sign-in: the first account with a confirmed email takes over the local user, once. Then set it back to `false`.

#### Removing expired guests

From `backend/`, run this on a schedule, for example every hour:

```bash
uv run python -m app.maintenance.remove_expired_guests --dry-run
uv run python -m app.maintenance.remove_expired_guests
```

It removes guests started more than `ERECALL_GUEST_RETENTION_HOURS` ago, with their conversations, and prints the count.

### Choosing a provider

`ERECALL_LLM_PROVIDER` in `backend/.env` picks where replies come from:

1. `fake`, the default. Replies with `You said: ` and your last message. No network call, no key. The tests use it.
2. `compatible`. Sends the conversation to a service that accepts the chat completions format, at `{ERECALL_LLM_BASE_URL}/chat/completions`, with `ERECALL_LLM_API_KEY` as a bearer token and `ERECALL_LLM_MODEL` as the model. Embeddings go to `{ERECALL_LLM_BASE_URL}/embeddings` with `ERECALL_EMBEDDING_MODEL`. All four must be set, or the backend will not start.

If the provider fails, the API returns status 502 with a plain message, keeps the user message, and the page shows the message. See [ADR 0006](adr/0006-use-a-chat-completions-compatible-provider-interface.md).

### Streamed replies

The chat page asks for replies with `POST /conversations/{id}/messages/stream` and `POST /conversations/{id}/reply/stream`, which send the reply in pieces as server-sent events: `start`, `memories`, many `delta`, then `done` or `error`. The reply grows on the page as it is written, and a Stop button takes the place of Send. Stop keeps what was written, stored with `stopped` set and a "Stopped" note under it, and no memories are taken from that message. A provider failure partway through stores no reply and shows Retry. The endpoints without `/stream` still work and return the whole reply at once.

With the fake provider, the reply comes one word at a time, with `ERECALL_FAKE_STREAM_DELAY_MS` (default 15) between words. Set it higher, for example 200, to have time to try Stop. See [backend/README.md](../backend/README.md#streamed-replies) for the events and [ADR 0013](adr/0013-stream-replies-with-server-sent-events.md).

### Memory extraction

After each reply is stored, the backend looks for things worth keeping in the user message and stores them as memory records. This runs in the background, so the reply never waits for it. The provider setting also picks the extractor:

1. With `fake`, `FakeMemoryExtractor` matches clear first-person sentences such as "Remember that ...", "My name is ...", "I like ...", "I don't like ...", "I am learning ...", "I want to ..." and "I've stopped ..." or "I no longer ...". The last two give a fact such as "The user has stopped learning Rust." Anything else gives no memories.
2. With `compatible`, `LanguageModelMemoryExtractor` asks the same service for a JSON list of memories and keeps only the items that pass validation. Its instruction defines each type: a fact is who the user is and their situation, a preference is what they like, dislike or prefer, an event is something that happened or is planned at a point in time, and a goal is something they are working towards or learning. When the user says something about them ended or changed, it writes the new situation, such as "The user now lives in Berlin."

Set `ERECALL_MEMORY_EXTRACTION_ENABLED=false` in `backend/.env` to turn extraction off. If the provider failed and the API returned 502, no extraction runs. See [ADR 0007](adr/0007-store-memories-as-records-linked-to-source-messages.md).

To see extracted memories locally, with the backend running on the fake provider:

```bash
curl -s -X POST http://127.0.0.1:8000/conversations
curl -s -X POST http://127.0.0.1:8000/conversations/<conversation id>/messages -H "Content-Type: application/json" -d '{"content": "Remember that I like green tea"}'
curl -s http://127.0.0.1:8000/memories
```

`GET /memories` lists the active memories, newest first, each with its type, content, confidence, status, `edited`, `applies_to_every_reply`, `created_at`, `updated_at`, `source_message_id`, `conversation_id` and `conversation_title`. Add `?status=archived` or `?status=all` to see archived memories, and `?conversation_id=<conversation id>` to see one conversation's memories. You can also open http://127.0.0.1:8000/docs and call the endpoints from there, or open the Memories page in the frontend. See [Memory controls](#memory-controls).

### Memory retrieval

Each stored memory is turned into a vector of 1536 numbers by an embedding provider and kept in a vector store. Before each reply, the backend embeds the new user message, finds the local user's active memories closest to it, and sends them first, as one system message, to the chat provider. The system message tells the provider these are things the user shared before, to use them when relevant and not to repeat them back unless asked. It is never stored as a conversation message.

1. The embedding provider follows `ERECALL_LLM_PROVIDER`. With `fake`, `FakeEmbeddingProvider` hashes the words of each text into a vector with no network call, so texts that share words come out as similar. With `compatible`, `CompatibleEmbeddingProvider` sends texts to `{ERECALL_LLM_BASE_URL}/embeddings` with the same key and the model in `ERECALL_EMBEDDING_MODEL`. The backend will not start without that model.
2. The vector store is chosen by `ERECALL_VECTOR_STORE`. Only `pgvector` is supported: vectors live in the `memory_embeddings` table in the same PostgreSQL database. Qdrant is planned as the next store, tracked in issue #13. See [ADR 0008](adr/0008-start-with-pgvector-behind-a-vector-store-interface.md).
3. At most `ERECALL_RETRIEVAL_LIMIT` memories are used, each with a cosine similarity of at least `ERECALL_RETRIEVAL_MIN_SIMILARITY`. Archived memories are never used.
4. New memories are embedded right after extraction stores them. If that fails, the memory is kept without a vector.
5. If embedding or search fails while answering, the reply goes ahead without memories.

Before the similarity search, the user's active memories with `applies_to_every_reply` true are added, newest first, at most `ERECALL_EVERY_REPLY_LIMIT` (default 5). They are preferences about how you want replies, such as "The user prefers short answers.", which share no meaning with most messages, so similarity alone would not find them. They come first in the system message, are not repeated by the search, and are sent even when embedding fails. Extraction sets the flag on such preferences: with `fake`, on preferences about answers or replies, such as "I prefer short answers", "Answer in Portuguese" or "Reply without emojis"; with `compatible`, when the model marks the item `"every_reply": true`. A memory that replaces a flagged one keeps the flag. See [ADR 0012](adr/0012-send-reply-preferences-with-every-reply.md).

The response of `POST /conversations/{id}/messages` lists the memories that were sent in `memories_used`, each with `applies_to_every_reply`. Under such a reply, the chat page shows a "Used 1 memory" or "Used N memories" chip, which opens a panel that lists them. Try it with the fake provider: send "Remember that I like green tea" in one conversation, then "What drink do I like?" in a new one. Then send "I prefer short answers" and ask anything in a new conversation: the list shows the preference with an "Every reply" mark.

### Memory upkeep

Before a new memory is stored, it is compared with what is already there. See [ADR 0010](adr/0010-reconcile-new-memories-and-let-users-control-them.md).

1. A memory whose text matches an active memory, ignoring case and surrounding spaces, is skipped.
2. Otherwise it is embedded, and the three most similar active memories with a cosine similarity of at least `ERECALL_MEMORY_RECONCILE_MIN_SIMILARITY` (default 0.6) are found.
3. A reconciler decides: keep the new memory, skip it because it repeats one, or keep it and archive the ones it replaces. It also gets the user message the memory came from. With `fake`, `FakeMemoryReconciler` skips when a memory of the same type has a similarity of 0.9 or more. Otherwise, when the message holds a clear ending phrase ("stopped", "no longer", "quit" or "don't ... anymore"), it replaces the memories with a similarity of 0.6 or more. Otherwise it keeps. With `compatible`, `LanguageModelMemoryReconciler` sends the message, cut to 1000 characters, with the memories and asks the chat service. It replaces when the new memory updates or contradicts one about the same thing, or when the message says an existing memory is no longer true.
4. Any error keeps the new memory. Archived memories are archived in the vector store too, so retrieval stops using them.

With the fake provider, send "I like green tea" and then "I like the green tea": the second is skipped. Send "I am learning Rust" and then "I've stopped learning Rust. I'm learning Go now.": "The user is learning Rust." is archived, and "The user has stopped learning Rust." and "The user is learning Go now." are active.

### Memory controls

The Memories page at http://127.0.0.1:3000/memories, linked from "Memories" in the top bar and the sidebar, lists memories with their type, text and the conversation they came from. The conversation title links back to it in the chat. Memories you changed show an "Edited" mark. The "Use in every reply" switch on each memory sends it with every reply and shows an "Every reply" mark; it is not counted as an edit. Use the Active, Archived and All tabs, each with a count, the search box and the Fact, Preference, Event and Goal filters to narrow the list. Each memory can be edited in place (text and type), archived or restored, and deleted after a second confirming "Delete". "Export" downloads every memory as `erecall-memories.json`.

The endpoints behind it:

1. `PATCH /memories/{id}` with any of `content`, `type`, `status` and `applies_to_every_reply`. A new text is embedded again. A change to text or type sets `edited` to true and confidence to 1.0.
2. `DELETE /memories/{id}` deletes the memory and its vector.
3. `GET /memories/export` returns every memory, active and archived, with `applies_to_every_reply`, its source message text and conversation, as a JSON file. Vectors are never included.
4. `DELETE /conversations/{id}` deletes a conversation with its messages, memories and vectors.

Unknown ids, and ids that belong to another user, return 404.

### Archiving old event memories

Events, such as a trip next week, stop being true. Facts, preferences and goals do not. From `backend/`:

```bash
uv run python -m app.maintenance.archive_stale_memories --dry-run
uv run python -m app.maintenance.archive_stale_memories
```

1. `--dry-run` prints how many active event memories have an `updated_at` older than `ERECALL_EVENT_MEMORY_DAYS` (default 90), and changes nothing.
2. Without it, those memories are archived, their vectors get the archived status, and the count is printed.
3. Memories you edited are never archived by it. Restoring an archived memory gives it a new `updated_at`.

### Draft blocks and copy buttons

Every chat request starts with a fixed system instruction, before the memory system message when there is one. It asks the model to decide, from what the user asked, whether part of the reply is meant to be taken and used somewhere else, such as an email, a letter, a poem, a README or a document. Only that part goes in a fenced block that opens with four backticks and the info string `draft`, or `draft markdown` for Markdown. Answers, explanations, advice and small talk are never drafts, and code stays in normal code blocks. The instruction is the `DRAFT_INSTRUCTION` constant in `backend/app/chat/instructions.py` and is never stored. When you have set a name in Settings, one short line with it, for example "The user's name is Sam.", is added at its end; without a name it is left out. Line breaks, control characters and repeated spaces are removed from the name before it is saved and again before it goes in the line.

The chat page shows a `draft` block as a card with a "Draft" label and a Copy button that copies plain text, and a `draft markdown` block as a card whose Copy button copies the Markdown source. Other fenced code blocks show their language and a Copy button that copies the code exactly. Inline code and your own messages never get a button.

There is no setting for copy buttons: the model alone decides which part of a reply goes in a draft block. If you ask for no copy button, or say you do not want your text in a copy box, the instruction tells the model to write that reply as normal Markdown. A lasting preference you state is kept as a normal memory and reaches the model through retrieval. See [ADR 0009](adr/0009-mark-drafts-with-a-fenced-block-chosen-by-the-model.md).

To try it with the fake provider, which repeats your message, send a message that holds a block itself, for example a four-backtick `draft` block or a fenced `rust` block.

### Reindexing memories

The reindex command embeds every active memory and stores its vector in the selected store, in batches. From `backend/`:

```bash
uv run python -m app.embeddings.reindex --missing-only
uv run python -m app.embeddings.reindex
```

1. `--missing-only` fills in only the memories that have no vector yet, for example after an embedding failure or after the upgrade to migration 0003.
2. Without it, every active memory is embedded again. Run this after changing the embedding model, since vectors from different models cannot be compared.
3. `--batch-size` sets how many memories go in one embedding request. The default is 100.

It prints counts only. It is also how memories move to another vector store later: add the store, switch `ERECALL_VECTOR_STORE`, and run it.

### Removing empty conversations

Before drafts, every click on "New conversation" saved an empty conversation. To clear those out, from `backend/`:

```bash
uv run python -m app.maintenance.remove_empty_conversations --dry-run
uv run python -m app.maintenance.remove_empty_conversations
```

1. `--dry-run` prints how many conversations have no messages, for every user, and deletes nothing.
2. Without it, those conversations are deleted and the count is printed. Conversations with messages are kept.
3. `--user-id <user id>` limits either one to one user.

### Evaluating memory quality

Three suites measure how well eRecall finds, retrieves and reconciles memories. Their data is made up and lives in `backend/evals/`. From `backend/`, with the database running:

```bash
ERECALL_LLM_PROVIDER=fake uv run python -m app.evals.run --suite all
ERECALL_LLM_PROVIDER=fake uv run python -m app.evals.run --suite retrieval --report evals/reports/retrieval.json
```

1. `--suite` is `extraction`, `retrieval`, `reconcile` or `all`, the default.
2. The command uses the providers chosen by `ERECALL_LLM_PROVIDER`. Retrieval and reconcile use `ERECALL_TEST_DATABASE_URL`, with a temporary user whose rows are deleted at the end. The app database is never touched.
3. While it runs, it writes one line per case to standard error, such as `extraction 7/26`. At the end it prints a table of scores and the names of the cases that did not pass. It never prints message or memory text.
4. `--report` writes every case, with what was expected and what was found, as JSON. Each memory found by retrieval has its similarity score. `backend/evals/reports/` is ignored by git.

Reading the scores, each from 0 to 1:

1. `extraction.precision`: of the memories found, the share that match an expected one, with the same type and every listed word.
2. `extraction.recall`: of the expected memories, the share that were found.
3. `retrieval.hit_rate_at_5`: of the queries that should find something, the share with an expected memory in the first five.
4. `retrieval.mrr`: mean reciprocal rank, 1 when an expected memory comes first and 0.5 when it comes second.
5. `retrieval.precision`: of the memories found by similarity for the queries that should find something, the share that were expected.
6. `retrieval.false_hit_rate`: of the queries that should find nothing, the share where similarity found something. Lower is better.

The memories listed in `reply_style` in `retrieval.json` are about how to reply, so they are stored with `applies_to_every_reply` true and come with every query. The retrieval scores look only at the memories found by similarity.
7. `reconcile.accuracy`: of the cases, the share with the right decision and the right memories replaced.

With the fake providers, the command exits with code 1 when a score misses its limit in `backend/evals/thresholds.json`, and CI runs it after the tests. The Result column shows `ok` or `below`. The fake providers are rule-based and miss cases a real model handles, so these limits catch changes, not quality.

With a real provider, set `ERECALL_LLM_PROVIDER=compatible` and its settings, and run the same command by hand. It calls the provider for every case, which costs money, and it never fails on the limits: the Result column shows `within` or `outside` the fake limit, for information only, and the exit code stays 0. Compare its scores before and after changing a prompt, a model or a threshold. See [ADR 0011](adr/0011-evaluate-memory-quality-and-trace-without-content.md).

### Logs, traces and metrics

The backend writes JSON log lines with `time`, `level`, `logger`, `message`, and `trace_id` when tracing is on. Each request gets one line with the method, route, status and duration. Log lines, spans and metrics hold ids, counts, durations, decisions, model names and status codes, never message or memory text.

To see traces and metrics locally, start the `observability` profile from the repository root:

```bash
docker compose --profile observability up -d
```

It runs one `grafana/otel-lgtm` container with Grafana on http://127.0.0.1:3001 and an OTLP HTTP receiver on 127.0.0.1:4318. It takes about a minute to be ready. Then start the backend with telemetry on, from `backend/`:

```bash
ERECALL_OTEL_ENABLED=true uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Send a few chat messages and open http://127.0.0.1:3001. Dashboards, eRecall, eRecall shows the reply rate, reply latency (p50 and p95), provider errors, memories stored, skipped and replaced, memories used per reply and extraction failures. Metrics are sent every 10 seconds, and rates need two samples, so allow a minute. Traces are in Explore with the Tempo data source; search for `service.name = erecall-backend`, or for the `trace_id` from a log line.

To stop it and keep the database running:

```bash
docker compose --profile observability stop observability
```

`docker compose up -d db` never starts it. See [infrastructure/README.md](../infrastructure/README.md).

### Environment variables

Root `.env`, read by Docker Compose:

| Variable | Default | Purpose |
| --- | --- | --- |
| `ERECALL_DB_PASSWORD` | none, required | Password of the `erecall` database user. |

`backend/.env`, read by the backend and by alembic:

| Variable | Default | Purpose |
| --- | --- | --- |
| `ERECALL_CORS_ORIGINS` | `http://127.0.0.1:3000` | Comma-separated list of browser origins allowed to call the API. |
| `ERECALL_DATABASE_URL` | none, required | Database for the app and the migrations. |
| `ERECALL_TEST_DATABASE_URL` | none, required for tests | Database for the tests. Its tables are cleared during test runs. |
| `ERECALL_LOCAL_USER_NAME` | `Local user` | The placeholder display name the first migration gives the local user. While the name is still this value, no name is set. The local user is the first user, found by age, so changing the name never loses it. |
| `ERECALL_LLM_PROVIDER` | `fake` | `fake` or `compatible`. |
| `ERECALL_LLM_BASE_URL` | none | Base URL of the chat completions service. Required for `compatible`. |
| `ERECALL_LLM_API_KEY` | none | Bearer key for the service. Required for `compatible`. Never logged or returned. |
| `ERECALL_LLM_MODEL` | none | Model name sent with each request. Required for `compatible`. |
| `ERECALL_LLM_TIMEOUT_SECONDS` | `60` | How long to wait for a reply. |
| `ERECALL_FAKE_STREAM_DELAY_MS` | `15` | Pause in milliseconds, from 0 to 1000, between the words of a streamed reply from the fake provider. |
| `ERECALL_MEMORY_EXTRACTION_ENABLED` | `true` | Set to `false` to stop extracting memories from new messages. |
| `ERECALL_VECTOR_STORE` | `pgvector` | Where memory vectors are kept. Only `pgvector` is supported; any other value stops the backend at startup. |
| `ERECALL_EMBEDDING_MODEL` | none | Embedding model sent to `{ERECALL_LLM_BASE_URL}/embeddings`. Required for `compatible`. |
| `ERECALL_RETRIEVAL_LIMIT` | `5` | Most memories found by similarity added to one reply, from 1 to 50. |
| `ERECALL_EVERY_REPLY_LIMIT` | `5` | Most memories marked "applies to every reply" added to one reply, newest first, from 0 to 50. |
| `ERECALL_RETRIEVAL_MIN_SIMILARITY` | `0.20` | Lowest cosine similarity, from -1 to 1, for a memory to be used. |
| `ERECALL_MEMORY_RECONCILE_MIN_SIMILARITY` | `0.6` | Lowest cosine similarity, from -1 to 1, for a stored memory to be compared with a new one. |
| `ERECALL_EVENT_MEMORY_DAYS` | `90` | Days without a change after which the archive command archives an event memory. |
| `ERECALL_OTEL_ENABLED` | `false` | Set to `true` to send traces and metrics with OpenTelemetry. When false, nothing is set up or sent. |
| `ERECALL_OTEL_ENDPOINT` | `http://127.0.0.1:4318` | Base URL of the OTLP HTTP receiver. |
| `ERECALL_AUTH_PROVIDER` | `fake` | `fake` (local work and tests only) or `supabase`. |
| `ERECALL_AUTH_ISSUER` | none | Token issuer, `https://<project>.supabase.co/auth/v1`. Required for `supabase`. |
| `ERECALL_AUTH_AUDIENCE` | `authenticated` | Expected audience of access tokens. |
| `ERECALL_GUEST_DAILY_MESSAGES` | `20` | Messages a guest can send in any 24 hours. |
| `ERECALL_GUEST_RETENTION_HOURS` | `24` | Hours after which a guest's token stops working and the guest can be removed. |
| `ERECALL_CLAIM_LOCAL_DATA` | `false` | `true` lets the first signed-in account take over the local user's data, once. |

Frontend, in `frontend/.env.local`:

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `http://127.0.0.1:8000` | Base URL of the backend API. Read at build time. |
| `NEXT_PUBLIC_AUTH_PROVIDER` | `fake` | `fake` or `supabase`. Without the next two values the app uses `fake`. |
| `NEXT_PUBLIC_SUPABASE_URL` | none | The Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | none | The project's publishable key. |
| `NEXT_PUBLIC_AUTH_GOOGLE` | none | `true` shows "Continue with Google". |

If you change the frontend port or address, add the new origin to `ERECALL_CORS_ORIGINS`.

## Checks

Run these before opening a pull request. CI runs the same commands in two jobs, `backend` and `frontend`, on every pull request and on every push to `main`. The backend job starts its own PostgreSQL 18 service with pgvector, from the same `pgvector/pgvector:pg18` image, with no password. See `.github/workflows/ci.yml`.

Backend, from `backend/`, with the database running:

```bash
uv sync --locked
uv run ruff check .
uv run ruff format --check .
uv run mypy app
uv run pytest
ERECALL_LLM_PROVIDER=fake uv run python -m app.evals.run --suite all
```

1. ruff lints and formats the code, with a line length of 100.
2. mypy checks `app/` in strict mode.
3. pytest runs the tests in `backend/tests/`. It runs the migrations on the test database once, then clears the conversation, message, memory and memory vector tables around each test and removes any user but the local one. The tests use the fake or scripted providers and the fake auth provider only; the Supabase checks use a key made in the test.
4. The evaluation command runs the three suites with the fake providers and fails when a score misses its limit. See [Evaluating memory quality](#evaluating-memory-quality).

Frontend, from `frontend/`:

```bash
npm ci
npm run lint
npm run typecheck
npm run test
npm run build
```

1. ESLint lints the code with the Next.js rules.
2. `tsc --noEmit` checks the types.
3. Vitest runs the unit tests in `src/lib/*.test.ts`: date grouping, conversation search, memory search and filters, plain-text copy, the theme, menu keys, documentation links, the conversation cache, the keyboard shortcuts, how many recent conversations fit in the sidebar, with Settings open or closed, the search in the dialog with every conversation, the greeting, the Settings list and what guests see, the spelling setting, the sign-in state, the token on requests, the 401 redirect and the account row.
4. `next build` confirms the app builds. It works without the Supabase values, with the fake provider.

Markdown checks arrive once there are enough docs to need them.

## Database changes

1. Change the models in `backend/app/db/models.py`.
2. Create a migration from `backend/`: `uv run alembic revision --autogenerate -m "short description"`.
3. Read the generated file in `backend/migrations/versions/` and fix it by hand where needed.
4. Run `uv run alembic upgrade head` and the tests.

## Testing

Tests grow with the risk of the code:

1. Unit tests for domain logic and provider interfaces.
2. Contract tests for shared schemas.
3. Integration tests for storage, retrieval and the API.
4. Browser tests for the main user flows once a client exists.
5. Regression tests for memory extraction, retrieval and upkeep.

## Configuration and secrets

1. Use environment variables for configuration.
2. Keep `.env` files local. They are ignored by git.
3. `.env.example` and `backend/.env.example` list every variable with empty values. Copy them and fill in your own.
4. Never commit real credentials, tokens, private keys or user data.

## Dependencies

1. Use the standard library or the framework before adding a package.
2. Write an ADR when a dependency shapes the design.
3. Do not add a service or library before the stage that needs it.
4. Weigh security, upkeep, portability and cost.

## Documentation

1. [README](../README.md): project overview.
2. [Architecture](architecture.md): system shape and boundaries.
3. [Roadmap](roadmap.md): the stages.
4. [Repository structure](repository-structure.md): what each folder is for.
5. [ADRs](adr/README.md): decisions with long-term effects.
6. [Contributing](../CONTRIBUTING.md) and [Security](../SECURITY.md): how to take part and how to report problems.

## Pull requests

Every pull request links an issue, uses the template headings and stays small. Update the docs when behavior, architecture or the contributor workflow changes. See [CONTRIBUTING.md](../CONTRIBUTING.md).
