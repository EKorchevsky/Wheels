"""Лавки: локальные веса редкостей каравана

Revision ID: 0009
Revises: 0008
"""
from alembic import op
import sqlalchemy as sa

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("shops", sa.Column("rarity_weights", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("shops", "rarity_weights")
