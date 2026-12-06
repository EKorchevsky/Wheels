from sqlalchemy import Boolean, Column, Date, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import relationship

from backend.database import Base


class Item(Base):
    __tablename__ = "items"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    source_url = Column(String, nullable=True)
    category = Column(String, nullable=False)
    sub_category = Column(String, nullable=True)
    rarity = Column(String, nullable=False)
    is_consumable = Column(Boolean, default=False, nullable=False)
    base_price = Column(Integer, default=50, nullable=False)
    is_template = Column(Boolean, default=False, nullable=False)


class Shop(Base):
    __tablename__ = "shops"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    city = Column(String, nullable=False)
    total_slots = Column(Integer, default=12)
    consumable_ratio = Column(Integer, default=30)
    allowed_categories = Column(JSON, nullable=True)
    price_multiplier = Column(Float, default=1.0)
    start_date = Column(Date, nullable=False)
    current_date = Column(Date, nullable=False)
    next_supply_date = Column(Date, nullable=False)
    supply_interval_days = Column(Integer, default=7)
    blacklisted_items = Column(JSON, default=list)

    inventory = relationship("ShopInventory", back_populates="shop", cascade="all, delete-orphan")
    logs = relationship("ShopLog", back_populates="shop", cascade="all, delete-orphan")
    special_orders = relationship("SpecialOrder", back_populates="shop", cascade="all, delete-orphan")
    snapshots = relationship("ShopSnapshot", back_populates="shop", cascade="all, delete-orphan")


class SpecialOrder(Base):
    __tablename__ = "special_orders"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shops.id", ondelete="CASCADE"), nullable=False, index=True)
    item_id = Column(Integer, ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True)
    customer_name = Column(String, default="Партия")
    order_date = Column(Date, nullable=False)
    delivery_date = Column(Date, nullable=False)
    price = Column(Integer, nullable=False)
    status = Column(String, default="pending")  # pending, ready, completed, cancelled

    shop = relationship("Shop", back_populates="special_orders")
    item = relationship("Item")


class ShopInventory(Base):
    __tablename__ = "shop_inventory"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shops.id", ondelete="CASCADE"), nullable=False, index=True)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False, index=True)
    target_date = Column(Date, nullable=False)
    quantity = Column(Integer, default=1)
    price = Column(Integer, nullable=False)
    # Цена при множителе 1.0, без округления. NULL у старых записей и спецзаказов.
    base_price = Column(Float, nullable=True)
    custom_name = Column(String, nullable=True)
    custom_sub_category = Column(String, nullable=True)

    shop = relationship("Shop", back_populates="inventory")
    item = relationship("Item")


class ShopSnapshot(Base):
    __tablename__ = "shop_snapshots"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shops.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at_sim_date = Column(Date, nullable=False)
    state_data = Column(JSON, nullable=False)

    shop = relationship("Shop", back_populates="snapshots")


class ShopLog(Base):
    __tablename__ = "shop_logs"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shops.id", ondelete="CASCADE"), nullable=False, index=True)
    date = Column(Date, nullable=False)
    message = Column(Text, nullable=False)

    shop = relationship("Shop", back_populates="logs")
