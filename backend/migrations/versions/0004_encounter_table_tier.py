"""encounter_tables.tier: режим расчёта по тиру (NULL — под партию)

Revision ID: 0004
Revises: 0003
"""
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE encounter_tables ADD COLUMN IF NOT EXISTS tier INTEGER")


def downgrade() -> None:
    op.execute("ALTER TABLE encounter_tables DROP COLUMN IF EXISTS tier")
