"""Базовая схема: то, что раньше создавал Base.metadata.create_all

Существующие таблицы пропускаются, поэтому миграция безопасна и для пустой,
и для уже работающей базы (alembic stamp не нужен).

Revision ID: 0001
Revises:
"""
from alembic import op
import sqlalchemy as sa

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def _id() -> sa.Column:
    return sa.Column("id", sa.Integer(), primary_key=True)


def _shop_fk() -> sa.Column:
    return sa.Column(
        "shop_id", sa.Integer(), sa.ForeignKey("shops.id", ondelete="CASCADE"), nullable=False
    )


def upgrade() -> None:
    existing = set(sa.inspect(op.get_bind()).get_table_names())

    def create(name: str, *columns: sa.Column) -> None:
        if name in existing:
            return
        op.create_table(name, _id(), *columns)
        op.create_index(f"ix_{name}_id", name, ["id"])

    create(
        "items",
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("source_url", sa.String()),
        sa.Column("category", sa.String(), nullable=False),
        sa.Column("sub_category", sa.String()),
        sa.Column("rarity", sa.String(), nullable=False),
        sa.Column("is_consumable", sa.Boolean(), nullable=False),
        sa.Column("base_price", sa.Integer(), nullable=False),
        sa.Column("is_template", sa.Boolean(), nullable=False),
    )
    create(
        "shops",
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("city", sa.String(), nullable=False),
        sa.Column("total_slots", sa.Integer()),
        sa.Column("consumable_ratio", sa.Integer()),
        sa.Column("allowed_categories", sa.JSON()),
        sa.Column("price_multiplier", sa.Float()),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("current_date", sa.Date(), nullable=False),
        sa.Column("next_supply_date", sa.Date(), nullable=False),
        sa.Column("supply_interval_days", sa.Integer()),
        sa.Column("blacklisted_items", sa.JSON()),
    )
    create(
        "special_orders",
        _shop_fk(),
        sa.Column(
            "item_id", sa.Integer(), sa.ForeignKey("items.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("customer_name", sa.String()),
        sa.Column("order_date", sa.Date(), nullable=False),
        sa.Column("delivery_date", sa.Date(), nullable=False),
        sa.Column("price", sa.Integer(), nullable=False),
        sa.Column("status", sa.String()),
    )
    create(
        "shop_inventory",
        _shop_fk(),
        sa.Column("item_id", sa.Integer(), sa.ForeignKey("items.id"), nullable=False),
        sa.Column("target_date", sa.Date(), nullable=False),
        sa.Column("quantity", sa.Integer()),
        sa.Column("price", sa.Integer(), nullable=False),
        sa.Column("custom_name", sa.String()),
        sa.Column("custom_sub_category", sa.String()),
    )
    create(
        "shop_snapshots",
        _shop_fk(),
        sa.Column("created_at_sim_date", sa.Date(), nullable=False),
        sa.Column("state_data", sa.JSON(), nullable=False),
    )
    create(
        "shop_logs",
        _shop_fk(),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
    )


def downgrade() -> None:
    raise NotImplementedError("Откат базовой схемы удалил бы все данные")
