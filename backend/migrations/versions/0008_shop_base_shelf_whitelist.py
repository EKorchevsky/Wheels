"""Лавки: базовая полка, белый список, потолок цены, скорость заказов, ротация

Revision ID: 0008
Revises: 0007
"""
from alembic import op
import sqlalchemy as sa

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("shops", sa.Column("base_shelf", sa.JSON(), nullable=False, server_default="[]"))
    op.add_column("shops", sa.Column("whitelist", sa.JSON(), nullable=False, server_default="[]"))
    op.add_column("shops", sa.Column("price_limit", sa.Float(), nullable=True))
    op.add_column(
        "shops",
        sa.Column("order_speed_multiplier", sa.Float(), nullable=False, server_default="1.0"),
    )
    op.add_column(
        "shop_inventory",
        sa.Column("caravans_survived", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "shop_inventory",
        sa.Column("is_base_shelf", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column("shop_inventory", "is_base_shelf")
    op.drop_column("shop_inventory", "caravans_survived")
    op.drop_column("shops", "order_speed_multiplier")
    op.drop_column("shops", "price_limit")
    op.drop_column("shops", "whitelist")
    op.drop_column("shops", "base_shelf")
