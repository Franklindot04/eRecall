# ADR 0008: Start with pgvector Behind a Vector Store Interface

## Status

Accepted

## Context

Stage 5 retrieves stored memories by meaning. Each memory is turned into a vector by an embedding model, and each new user message is compared with those vectors to find the closest memories.

[ADR 0004](0004-document-technology-direction-before-implementation.md) named Qdrant for vector storage. Running Qdrant now would add a second database to start locally and in CI, and a second place that has to stay in step with the `memories` table when a memory is archived or deleted. At this stage there is one local user and a small number of memories.

## Decision

1. The first vector store is PostgreSQL with the pgvector extension, in the database eRecall already uses:
   1. Local development and CI use the `pgvector/pgvector:pg18` image in place of `postgres:18`. Nothing else about the database changes.
   2. Migration 0003 creates the `vector` extension and a `memory_embeddings` table: `memory_id` (primary key, foreign key to `memories` with cascade on delete), `user_id`, `status`, `model`, `embedding` as `vector(1536)`, `created_at` and `updated_at`.
   3. An HNSW index with cosine distance serves the search, and an index on `(user_id, status)` serves the filter.
2. The reasons to start here:
   1. One database. There is nothing new to run, back up or secure.
   2. Deletes and status in one transaction. Deleting a memory, or the message, conversation or user it came from, removes its vector through the cascade in the same transaction, so no vector outlives its memory.
   3. Fewer services. The app, the tests and the reindex command all talk to the same database.
   4. Simpler CI. The backend job keeps a single database service; only its image changes.
3. All retrieval, indexing, archiving and deletion code goes through a `VectorStore` protocol in `backend/app/vectors/`, with `upsert`, `delete`, `set_status`, `search` and `stored_ids`. No other module imports pgvector or writes to the `memory_embeddings` table.
   1. Every store keeps the user and the status next to each vector, so a search can filter by user and by active status without reading the `memories` table. This is what lets a store live outside PostgreSQL.
   2. `search` returns `(memory_id, similarity)` pairs for active memories only, most similar first. The caller loads the memories from PostgreSQL in that order.
   3. `delete` exists even though the cascade already removes pgvector rows, because a store outside PostgreSQL has no cascade.
4. `ERECALL_VECTOR_STORE` picks the store. Only `pgvector` is accepted now, and it is the default. Any other value stops the backend at startup with a clear message. The list of stores lives in one place, in `backend/app/vectors/__init__.py`.
5. Qdrant is the planned next store, tracked in issue #13.

## When to move

Move to Qdrant when one of these happens:

1. Memory count per user grows to the point where the HNSW index no longer fits comfortably in the database's memory, or index builds slow down writes.
2. Search latency at the 95th percentile becomes a noticeable part of the reply time, and tuning the index does not fix it.
3. Deployment needs search to run as its own service, scaled or placed apart from PostgreSQL.

## How to move

1. Add a `QdrantVectorStore` that implements `VectorStore` and register it next to `pgvector`.
2. Start Qdrant locally and in CI, and add its settings.
3. Set `ERECALL_VECTOR_STORE` to the new store.
4. Run `uv run python -m app.embeddings.reindex` to embed every active memory and fill the new store.

No retrieval, indexing or chat code changes, because it only talks to `VectorStore`.

## Consequences

1. Stage 5 adds no new service. The only change to the local setup is the database image.
2. Vectors and memories cannot drift apart on delete, because PostgreSQL enforces it.
3. Search shares resources with the rest of the database. That is fine at this size and is one of the triggers above.
4. A second store has to keep user and status itself and handle `delete` and `set_status`. The protocol makes that explicit.
5. Vectors are 1536 numbers long. An embedding model with another size needs a new migration and a full reindex.
6. Vectors from different embedding models cannot be compared. Each row records its model; after changing the model, run the reindex without `--missing-only`.
