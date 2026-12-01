"""Add users.is_read_only: a login that may look but never change anything (the public demo).

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-01

"""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("is_read_only", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column("users", "is_read_only")
