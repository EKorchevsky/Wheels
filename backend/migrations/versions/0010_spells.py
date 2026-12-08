"""Справочник заклинаний

Revision ID: 0010
Revises: 0009
"""
from alembic import op
import sqlalchemy as sa

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "spells",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("level", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("school", sa.String(), nullable=True),
        sa.Column("casting_time", sa.String(), nullable=True),
        sa.Column("range", sa.String(), nullable=True),
        sa.Column("components", sa.String(), nullable=True),
        sa.Column("duration", sa.String(), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
    )
    op.create_index("ix_spells_name", "spells", ["name"])


def downgrade() -> None:
    op.drop_index("ix_spells_name", table_name="spells")
    op.drop_table("spells")
