"""Create the memories table.

Revision: 0002
Revises: 0001
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "memories",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("source_message_id", sa.Uuid(), nullable=False),
        sa.Column("type", sa.String(length=16), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("confidence", sa.Float(), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="active", nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "type IN ('fact', 'preference', 'event', 'goal')", name="memories_type_check"
        ),
        sa.CheckConstraint("status IN ('active', 'archived')", name="memories_status_check"),
        sa.CheckConstraint("confidence >= 0 AND confidence <= 1", name="memories_confidence_check"),
        sa.CheckConstraint(
            "char_length(content) BETWEEN 1 AND 500", name="memories_content_length_check"
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="memories_user_id_fkey", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["source_message_id"],
            ["messages.id"],
            name="memories_source_message_id_fkey",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="memories_pkey"),
    )
    op.create_index("ix_memories_user_id_status", "memories", ["user_id", "status"])
    op.create_index("ix_memories_source_message_id", "memories", ["source_message_id"])


def downgrade() -> None:
    op.drop_index("ix_memories_source_message_id", table_name="memories")
    op.drop_index("ix_memories_user_id_status", table_name="memories")
    op.drop_table("memories")
