"""Хекскроул: ruleset_config и watch_state в hex_maps

Revision ID: 0006
Revises: 0005
"""
from alembic import op
import sqlalchemy as sa

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("hex_maps", sa.Column("ruleset_config", sa.JSON(), nullable=True))
    op.add_column("hex_maps", sa.Column("watch_state", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("hex_maps", "watch_state")
    op.drop_column("hex_maps", "ruleset_config")
