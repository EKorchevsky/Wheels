from sqlalchemy import Column, Float, Integer, String, Boolean, ForeignKey, JSON, Date, Text
from sqlalchemy.orm import relationship
import datetime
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
    total_slots = Column(Integer, default=12) # <-- Добавляем лимит слотов
    consumable_ratio = Column(Integer, default=30)
    allowed_categories = Column(JSON, nullable=True)
    price_multiplier = Column(Float, default=1.0)
    start_date = Column(Date, nullable=False)
    current_date = Column(Date, nullable=False)
    next_supply_date = Column(Date, nullable=False)
    supply_interval_days = Column(Integer, default=7)
    blacklisted_items = Column(JSON, default=[])
    # Отношения магазина
    inventory = relationship("ShopInventory", back_populates="shop", cascade="all, delete-orphan")
    logs = relationship("ShopLog", back_populates="shop", cascade="all, delete-orphan")
    special_orders = relationship("SpecialOrder", back_populates="shop", cascade="all, delete-orphan")


class SpecialOrder(Base):
    __tablename__ = "special_orders"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shops.id", ondelete="CASCADE"), nullable=False)
    item_id = Column(Integer, ForeignKey("items.id", ondelete="CASCADE"), nullable=False)
    customer_name = Column(String, default="Партия")
    order_date = Column(Date, nullable=False)
    delivery_date = Column(Date, nullable=False)
    price = Column(Integer, nullable=False)
    status = Column(String, default="pending")  # pending, ready, completed, cancelled

    # Внутри SpecialOrder отношение должно называться 'shop', а НЕ 'special_orders'
    shop = relationship("Shop", back_populates="special_orders")
    item = relationship("Item")

class ShopInventory(Base):
    __tablename__ = "shop_inventory"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shops.id", ondelete="CASCADE"), nullable=False)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    target_date = Column(Date, nullable=False)
    quantity = Column(Integer, default=1)
    price = Column(Integer, nullable=False)
    
    # Конкретизация для обобщенных предметов (+1, +2 и т.д.)
    custom_name = Column(String, nullable=True)
    custom_sub_category = Column(String, nullable=True)

    shop = relationship("Shop", back_populates="inventory")
    item = relationship("Item")

class ShopSnapshot(Base):
    __tablename__ = "shop_snapshots"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shops.id", ondelete="CASCADE"), nullable=False)
    created_at_sim_date = Column(Date, nullable=False)  # Игровая дата на момент снимка
    state_data = Column(JSON, nullable=False)           # Слепок полок и параметров
class ShopLog(Base):
    __tablename__ = "shop_logs"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shops.id", ondelete="CASCADE"), nullable=False)
    date = Column(Date, nullable=False)
    message = Column(Text, nullable=False)

    shop = relationship("Shop", back_populates="logs")