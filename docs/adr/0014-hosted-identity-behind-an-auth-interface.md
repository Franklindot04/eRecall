# ADR 0014: Hosted Identity Behind an Auth Interface

## Status

Accepted

## Context

eRecall served one person, the local user created by the first migration, and every route used that user's rows. To put it on the web, each request has to say who sent it, each person must see only their own conversations and memories, and people who only want to try it should be able to chat without making an account.

Running sign-up, password storage, email confirmation, password resets and GitHub or Google sign-in ourselves is a lot of work that is easy to get wrong. A hosted identity service does all of that, but the backend should not depend on one service in a way that makes it hard to change, test or run without a network.

## Decision

1. The backend checks tokens through an `AuthProvider` protocol in `backend/app/auth/`, like the chat and embedding providers: `verify(token)` returns the subject, email, display name and whether the email is confirmed, or raises `AuthError`. `ERECALL_AUTH_PROVIDER` picks the provider.
2. `SupabaseAuthProvider` checks Supabase access tokens on its own: the signature against the public keys at `{ERECALL_AUTH_ISSUER}/.well-known/jwks.json`, kept for ten minutes, the issuer, the audience (`ERECALL_AUTH_AUDIENCE`, default `authenticated`) and the expiry. Only asymmetric algorithms (ES256, RS256, EdDSA) are accepted, so a token signed with a shared secret is refused. It never calls the Supabase API and needs no secret.
3. `FakeAuthProvider` accepts `fake:<subject>:<email>` for tests and local work. It refuses to load unless `ERECALL_AUTH_PROVIDER` is `fake`, so it cannot be turned on by mistake next to Supabase.
4. Migration 0007 adds `auth_subject` (unique), `email`, `is_guest`, `guest_token_hash` (unique) and `last_seen_at` to `users`. The first request from a new subject creates its user. With `ERECALL_CLAIM_LOCAL_DATA` and a confirmed email, the first account takes over the local user instead, once, so data kept before accounts is not lost.
5. A current-user dependency replaces the local-user one on every route. Without a valid token the answer is 401, except `/health` and `POST /auth/guest`. Every query was already filtered by user id, so one user's ids give 404 to another.
6. `POST /auth/guest` returns a random token once and stores only its SHA-256 hash. Guests send `Authorization: Guest <token>`. They can chat, but memories are neither looked up nor extracted, the memories routes answer 403, and they can send `ERECALL_GUEST_DAILY_MESSAGES` messages in any 24 hours. After `ERECALL_GUEST_RETENTION_HOURS` their token stops working and `app.maintenance.remove_expired_guests` removes them with their conversations.
7. The frontend wraps both providers in `src/lib/auth.ts`. Supabase is used only when `NEXT_PUBLIC_AUTH_PROVIDER` is `supabase` and its URL and publishable key are set; otherwise the fake provider is used, so the app builds and runs without them. `api.ts` adds the token to every request, and a 401 sends the user to `/sign-in`, which brings them back afterwards.

## Alternatives considered

1. Our own accounts and passwords. Rejected: email confirmation, resets, rate limits and social sign-in are a large amount of work and a lasting security duty.
2. Calling the Supabase API on each request to look up the user. Rejected: it adds a network call and a point of failure to every request, and needs a secret on the backend. Checking the signature against public keys does neither.
3. Supabase's own row-level security with the browser talking to the database. Rejected: the backend already owns all data access, retrieval and memory extraction, and moving that into database rules would split the logic in two places.
4. Supabase anonymous sign-ins for guests. Rejected: guests would become accounts in the identity service. A guest token from our own backend keeps guests and their limits in one place and needs no provider at all.

## Consequences

1. Deploying with accounts needs a Supabase project, its issuer URL on the backend and its URL and publishable key on the frontend. No secrets are needed on either side.
2. Tests and local work use the fake provider and never sign in to a real service. The Supabase checks are tested with keys made in the tests and served from a fake key set.
3. Changing identity service later means writing one provider class on each side and moving `auth_subject` values.
4. The guest limit is per guest. Anyone can start a new guest, so a limit per address or a rate limit in front of `POST /auth/guest` is still needed before the app is public.
5. Maintenance commands work across all users; `remove_empty_conversations` takes `--user-id` to limit it to one.
