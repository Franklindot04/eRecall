"""Add account and guest columns to users.

Revision: 0007
Revises: 0006
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("auth_subject", sa.String(length=255), nullable=True))
    op.add_column("users", sa.Column("email", sa.String(length=320), nullable=True))
    op.add_column(
        "users",
        sa.Column("is_guest", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    op.add_column("users", sa.Column("guest_token_hash", sa.String(length=64), nullable=True))
    op.add_column("users", sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True))
    op.create_unique_constraint("users_auth_subject_key", "users", ["auth_subject"])
    op.create_unique_constraint("users_guest_token_hash_key", "users", ["guest_token_hash"])
    # Finding expired guests reads only guest rows.
    op.create_index(
        "ix_users_guest_created_at",
        "users",
        ["created_at"],
        postgresql_where=sa.text("is_guest"),
    )


def downgrade() -> None:
    op.drop_index("ix_users_guest_created_at", table_name="users")
    op.drop_constraint("users_guest_token_hash_key", "users", type_="unique")
    op.drop_constraint("users_auth_subject_key", "users", type_="unique")
    op.drop_column("users", "last_seen_at")
    op.drop_column("users", "guest_token_hash")
    op.drop_column("users", "is_guest")
    op.drop_column("users", "email")
    op.drop_column("users", "auth_subject")
