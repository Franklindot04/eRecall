"""Create the vector extension and the memory_embeddings table.

Revision: 0003
Revises: 0002
"""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

EMBEDDING_DIMENSIONS = 1536


class _Vector(sa.types.UserDefinedType[Any]):
    """The pgvector column type, spelled out so this migration needs no extra import."""

    cache_ok = True

    def get_col_spec(self, **kw: Any) -> str:
        return f"vector({EMBEDDING_DIMENSIONS})"


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.create_table(
        "memory_embeddings",
        sa.Column("memory_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("model", sa.String(length=200), nullable=False),
        sa.Column("embedding", _Vector(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "status IN ('active', 'archived')", name="memory_embeddings_status_check"
        ),
        sa.ForeignKeyConstraint(
            ["memory_id"],
            ["memories.id"],
            name="memory_embeddings_memory_id_fkey",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("memory_id", name="memory_embeddings_pkey"),
    )
    op.create_index(
        "ix_memory_embeddings_user_id_status", "memory_embeddings", ["user_id", "status"]
    )
    op.create_index(
        "ix_memory_embeddings_embedding_hnsw",
        "memory_embeddings",
        ["embedding"],
        postgresql_using="hnsw",
        postgresql_ops={"embedding": "vector_cosine_ops"},
    )


def downgrade() -> None:
    op.drop_index("ix_memory_embeddings_embedding_hnsw", table_name="memory_embeddings")
    op.drop_index("ix_memory_embeddings_user_id_status", table_name="memory_embeddings")
    op.drop_table("memory_embeddings")
    op.execute("DROP EXTENSION IF EXISTS vector")
