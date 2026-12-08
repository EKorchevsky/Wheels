"""Предметы: настройки подстановки заклинаний

Revision ID: 0012
Revises: 0011
"""
from alembic import op
import sqlalchemy as sa

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "items",
        sa.Column("is_enspelled", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column("items", sa.Column("enspelled_schools", sa.JSON(), nullable=True))
    op.add_column("items", sa.Column("enspelled_levels", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("items", "enspelled_levels")
    op.drop_column("items", "enspelled_schools")
    op.drop_column("items", "is_enspelled")
