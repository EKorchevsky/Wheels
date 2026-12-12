"""Витрина: закрепление товаров и связь со спецзаказом

Revision ID: 0013
Revises: 0012
"""
from alembic import op
import sqlalchemy as sa

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # batch: SQLite не умеет добавлять внешний ключ через ALTER TABLE
    with op.batch_alter_table("shop_inventory") as batch:
        batch.add_column(
            sa.Column("is_pinned", sa.Boolean(), nullable=False, server_default=sa.text("false"))
        )
        batch.add_column(sa.Column("order_id", sa.Integer(), nullable=True))
        batch.create_foreign_key(
            "fk_shop_inventory_order_id",
            "special_orders",
            ["order_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch.create_index("ix_shop_inventory_order_id", ["order_id"])
    _link_existing_order_rows()


def _link_existing_order_rows() -> None:
    """Связывает уже лежащие строки «[Заказ: ...]» с их заказами."""
    bind = op.get_bind()
    rows = bind.execute(
        sa.text(
            "SELECT id, shop_id, item_id, custom_name FROM shop_inventory "
            "WHERE custom_name LIKE '[Заказ:%' ORDER BY id"
        )
    ).fetchall()
    orders = bind.execute(
        sa.text(
            "SELECT id, shop_id, item_id, customer_name FROM special_orders "
            "WHERE status = 'ready' ORDER BY id"
        )
    ).fetchall()
    used = set()
    for row_id, shop_id, item_id, name in rows:
        order_id = next(
            (
                o_id
                for o_id, o_shop, o_item, customer in orders
                if o_id not in used
                and (o_shop, o_item) == (shop_id, item_id)
                and name.startswith(f"[Заказ: {customer}]")
            ),
            None,
        )
        if order_id is None:
            # Заказ не найден: строка всё равно не должна уехать с караваном
            bind.execute(
                sa.text("UPDATE shop_inventory SET is_pinned = :yes WHERE id = :id"),
                {"yes": True, "id": row_id},
            )
            continue
        used.add(order_id)
        bind.execute(
            sa.text("UPDATE shop_inventory SET order_id = :order WHERE id = :id"),
            {"order": order_id, "id": row_id},
        )


def downgrade() -> None:
    with op.batch_alter_table("shop_inventory") as batch:
        batch.drop_index("ix_shop_inventory_order_id")
        batch.drop_constraint("fk_shop_inventory_order_id", type_="foreignkey")
        batch.drop_column("order_id")
        batch.drop_column("is_pinned")
