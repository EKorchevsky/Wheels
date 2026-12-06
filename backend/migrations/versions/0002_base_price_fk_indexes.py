"""shop_inventory.base_price и индексы на внешние ключи

Колонка base_price могла быть добавлена вручную, поэтому сначала проверяем схему.

Revision ID: 0002
Revises: 0001
"""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

FK_INDEXES = [
    ("special_orders", "shop_id"),
    ("special_orders", "item_id"),
    ("shop_inventory", "shop_id"),
    ("shop_inventory", "item_id"),
    ("shop_snapshots", "shop_id"),
    ("shop_logs", "shop_id"),
]


def upgrade() -> None:
    columns = {c["name"]: c for c in sa.inspect(op.get_bind()).get_columns("shop_inventory")}
    base_price = columns.get("base_price")

    if base_price is None:
        op.add_column("shop_inventory", sa.Column("base_price", sa.Float(), nullable=True))
    elif not isinstance(base_price["type"], sa.Float) or not base_price["nullable"]:
        raise RuntimeError(
            "shop_inventory.base_price уже есть, но отличается от ожидаемой "
            f"(DOUBLE PRECISION, NULL): type={base_price['type']}, "
            f"nullable={base_price['nullable']}. Исправьте колонку и повторите."
        )

    for table, column in FK_INDEXES:
        op.create_index(f"ix_{table}_{column}", table, [column], if_not_exists=True)


def downgrade() -> None:
    # base_price не удаляем: в ней данные, а повторный upgrade её просто пропустит
    for table, column in FK_INDEXES:
        op.drop_index(f"ix_{table}_{column}", table_name=table, if_exists=True)
