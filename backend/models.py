from sqlalchemy import Boolean, Column, Date, DateTime, Float, ForeignKey, Index, Integer, JSON, String, Text, false, func
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import relationship

from backend.database import Base

# JSONB в PostgreSQL, обычный JSON в SQLite
JSONType = JSON().with_variant(postgresql.JSONB(), "postgresql")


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
    # При выкладке на витрину получает случайное заклинание в скобках
    is_enspelled = Column(Boolean, nullable=False, default=False, server_default=false())
    # NULL или [] — любые школы
    enspelled_schools = Column(JSON(none_as_null=True), nullable=True)
    # NULL или [] — круги по редкости (DMG 2024)
    enspelled_levels = Column(JSON(none_as_null=True), nullable=True)


class Spell(Base):
    __tablename__ = "spells"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False, index=True)
    # 0 — заговор, 1–9 — круги
    level = Column(Integer, nullable=False, default=0, server_default="0")
    school = Column(String, nullable=True)
    source_url = Column(String, nullable=True)
    description = Column(Text, nullable=True)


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
    # Всегда в наличии: [{item_id, min_qty, max_qty}]
    base_shelf = Column(JSON, nullable=False, default=list, server_default="[]")
    # Непустой список ограничивает случайные поставки этими предметами
    whitelist = Column(JSON, nullable=False, default=list, server_default="[]")
    # Потолок каталожной цены для поставок каравана, NULL — без ограничения
    price_limit = Column(Float, nullable=True)
    order_speed_multiplier = Column(Float, nullable=False, default=1.0, server_default="1.0")
    # Веса редкостей каравана {редкость: вес}, NULL — стандартные
    rarity_weights = Column(JSON(none_as_null=True), nullable=True, default=None)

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
    caravans_survived = Column(Integer, nullable=False, default=0, server_default="0")
    is_base_shelf = Column(Boolean, nullable=False, default=False, server_default=false())
    # Закреплённый товар не уезжает с караваном
    is_pinned = Column(Boolean, nullable=False, default=False, server_default=false())
    # Спецзаказ, ради которого строка лежит на витрине
    order_id = Column(
        Integer,
        ForeignKey("special_orders.id", ondelete="SET NULL", name="fk_shop_inventory_order_id"),
        nullable=True,
        index=True,
    )

    shop = relationship("Shop", back_populates="inventory")
    item = relationship("Item")
    order = relationship("SpecialOrder")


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


class Monster(Base):
    __tablename__ = "monsters"
    __table_args__ = (Index("ix_monsters_name_source", "name", "source", unique=True),)

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    source = Column(String, nullable=False)
    page = Column(Integer, nullable=True)
    cr = Column(String, nullable=False)
    cr_numeric = Column(Float, nullable=False, index=True)
    xp = Column(Integer, nullable=False, index=True)
    xp_lair = Column(Integer, nullable=True)
    creature_type = Column(String, nullable=False, index=True)
    creature_tags = Column(JSONType, nullable=False, default=list)
    size = Column(String, nullable=False, default="")
    alignment = Column(JSONType, nullable=False, default=list)
    # NULL, если в источнике только текстовое значение (special)
    ac = Column(Integer, nullable=True)
    hp_avg = Column(Integer, nullable=True)
    environment = Column(JSONType, nullable=False, default=list)
    treasure = Column(JSONType, nullable=False, default=list)
    group_name = Column(String, nullable=True)
    is_legendary = Column(Boolean, nullable=False, default=False)
    has_lair = Column(Boolean, nullable=False, default=False)
    has_spellcasting = Column(Boolean, nullable=False, default=False)
    can_fly = Column(Boolean, nullable=False, default=False)
    can_swim = Column(Boolean, nullable=False, default=False)
    can_burrow = Column(Boolean, nullable=False, default=False)
    combat_tags = Column(JSONType, nullable=False, default=dict)
    statblock = Column(JSONType, nullable=False, default=dict)

    @property
    def is_named_npc(self) -> bool:
        sb = self.statblock
        return isinstance(sb, dict) and bool(sb.get("isNpc") or sb.get("isNamedCreature"))


class EncounterTable(Base):
    __tablename__ = "encounter_tables"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    table_type = Column(String, nullable=False)  # hexcrawl_2d6, region_d100, region_d20, single
    dice_formula = Column(String, nullable=False)  # 2d6, 1d100, 1d20, single
    environment = Column(String, nullable=True)
    party_size = Column(Integer, nullable=False, default=4)
    party_level = Column(Integer, nullable=False, default=1)
    tier = Column(Integer, nullable=True)  # None — под партию, 1–4 — по тиру
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    entries = relationship(
        "EncounterEntry",
        back_populates="table",
        cascade="all, delete-orphan",
        order_by="(EncounterEntry.roll_min, EncounterEntry.id)",
    )


class EncounterEntry(Base):
    __tablename__ = "encounter_entries"

    id = Column(Integer, primary_key=True)
    table_id = Column(
        Integer, ForeignKey("encounter_tables.id", ondelete="CASCADE"), nullable=False, index=True
    )
    roll_min = Column(Integer, nullable=False)
    roll_max = Column(Integer, nullable=False)
    title = Column(String, nullable=True)
    is_empty = Column(Boolean, nullable=False, default=False)
    is_locked = Column(Boolean, nullable=False, default=False)
    target_difficulty = Column(String, nullable=True)  # low, moderate, high
    condition_tag = Column(String, nullable=True)
    situations = Column(JSONType, nullable=False, default=list)
    notes = Column(Text, nullable=True)

    table = relationship("EncounterTable", back_populates="entries")
    monsters = relationship(
        "EncounterEntryMonster",
        back_populates="entry",
        cascade="all, delete-orphan",
        order_by="EncounterEntryMonster.id",
    )


class EncounterEntryMonster(Base):
    __tablename__ = "encounter_entry_monsters"

    id = Column(Integer, primary_key=True)
    entry_id = Column(
        Integer, ForeignKey("encounter_entries.id", ondelete="CASCADE"), nullable=False, index=True
    )
    monster_id = Column(
        Integer, ForeignKey("monsters.id", ondelete="CASCADE"), nullable=False, index=True
    )
    count_formula = Column(String, nullable=False, default="1")
    in_lair = Column(Boolean, nullable=False, default=False)

    entry = relationship("EncounterEntry", back_populates="monsters")
    monster = relationship("Monster")


# Модели карты регистрируются в Base.metadata (для Alembic и create_all)
from backend.map_models import HexCell, HexMap  # noqa: E402,F401
