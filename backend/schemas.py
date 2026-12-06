from datetime import date
from typing import Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

ITEM_TAXONOMY: Dict[str, List[str]] = {
    "Оружие": [
        "Боевой молот", "Боевой топор", "Булава", "Вязанка дротиков", "Глефа",
        "Двуручный меч", "Длинный лук", "Длинный меч", "Дротик", "Кинжал",
        "Короткий лук", "Короткий меч", "Копье", "Легкий арбалет", "Молот",
        "Пика", "Полуторный меч", "Рапира", "Секира", "Тяжёлый арбалет",
        "Трезубец", "Цеп",
    ],
    "Броня": [
        "Стеганый доспех", "Кожаный доспех", "Проклепанная кожа",
        "Шкурный доспех", "Кольчужная рубаха", "Чешуйчатый доспех", "Кираса", "Полулаты",
        "Кольчужный доспех", "Наборный доспех", "Латы",
    ],
    "Щит": [],
    "Зелья": [],
    "Свитки": [],
    "Чудесные предметы": [],
    "Посохи": [],
    "Волшебные палочки": [],
    "Кольца": [],
}

ALLOWED_RARITIES = ["Обычный", "Необычный", "Редкий", "Очень редкий", "Легендарный"]

# Верхние границы подобраны так, чтобы расчёты цен (наценка, разброс каравана,
# пересчёт при смене множителя) не переполняли INTEGER в PostgreSQL.
MAX_PRICE = 1_000_000
MAX_PRICE_MULTIPLIER = 100.0
MAX_QUANTITY = 10_000
MAX_DELIVERY_DAYS = 3650


class ItemCreate(BaseModel):
    name: str = Field(min_length=1)
    source_url: Optional[str] = None
    category: str
    sub_category: Optional[str] = None
    rarity: str = "Обычный"
    is_consumable: bool = False
    base_price: int = Field(default=50, ge=1, le=MAX_PRICE)
    is_template: bool = False

    @field_validator("name", "source_url")
    @classmethod
    def reject_nul(cls, v: Optional[str]) -> Optional[str]:
        # PostgreSQL не хранит символ NUL в строках
        if v is not None and "\x00" in v:
            raise ValueError("Недопустимый символ NUL в строке")
        return v

    @field_validator("category")
    @classmethod
    def validate_category(cls, v: str) -> str:
        if v not in ITEM_TAXONOMY:
            raise ValueError(
                f"Неизвестная категория '{v}'. Разрешены: {list(ITEM_TAXONOMY.keys())}"
            )
        return v

    @field_validator("rarity")
    @classmethod
    def validate_rarity(cls, v: str) -> str:
        if v not in ALLOWED_RARITIES:
            raise ValueError(
                f"Неизвестная редкость '{v}'. Разрешены: {ALLOWED_RARITIES}"
            )
        return v

    @model_validator(mode="after")
    def validate_sub_category(self):
        if not self.sub_category:
            if not self.is_template and self.category in ("Оружие", "Броня"):
                raise ValueError(f"Для '{self.category}' обязателен подтип.")
            self.sub_category = None
            return self

        allowed_subs = ITEM_TAXONOMY.get(self.category, [])

        if self.is_template:
            subs = [s.strip() for s in self.sub_category.split(",") if s.strip()]
            for s in subs:
                if s not in allowed_subs:
                    raise ValueError(f"Подтип '{s}' недопустим. Разрешены: {allowed_subs}")
            self.sub_category = ", ".join(subs)
        else:
            if self.sub_category not in allowed_subs:
                raise ValueError(
                    f"Подтип '{self.sub_category}' недопустим. Разрешены: {allowed_subs}"
                )

        return self


class ItemUpdatePayload(BaseModel):
    name: Optional[str] = None
    source_url: Optional[str] = None
    category: Optional[str] = None
    sub_category: Optional[str] = None
    rarity: Optional[str] = None
    base_price: Optional[int] = Field(default=None, ge=1, le=MAX_PRICE)
    is_consumable: Optional[bool] = None
    is_template: Optional[bool] = None

    @field_validator("category")
    @classmethod
    def validate_category(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in ITEM_TAXONOMY:
            raise ValueError(
                f"Неизвестная категория '{v}'. Разрешены: {list(ITEM_TAXONOMY.keys())}"
            )
        return v

    @field_validator("rarity")
    @classmethod
    def validate_rarity(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in ALLOWED_RARITIES:
            raise ValueError(
                f"Неизвестная редкость '{v}'. Разрешены: {ALLOWED_RARITIES}"
            )
        return v


def merge_item_update(current: object, payload: ItemUpdatePayload) -> ItemCreate:
    """Накладывает PATCH на текущий предмет и проверяет результат правилами создания."""
    data = {field: getattr(current, field) for field in ItemCreate.model_fields}
    data.update(payload.model_dump(exclude_unset=True))
    return ItemCreate.model_validate(data)


class ShopCreate(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str
    city: str
    total_slots: int = Field(default=12, ge=1, le=100)
    price_multiplier: float = Field(
        default=1.0, ge=0.1, le=MAX_PRICE_MULTIPLIER, allow_inf_nan=False
    )
    start_date: Optional[date] = None
    supply_interval_days: int = Field(default=7, ge=1, le=365)
    consumable_ratio: int = Field(default=30, ge=0, le=100)
    allowed_categories: Optional[List[str]] = None
    blacklisted_items: List[int] = Field(default_factory=list)


class ShopUpdatePrice(BaseModel):
    price_multiplier: float = Field(ge=0.1, le=MAX_PRICE_MULTIPLIER, allow_inf_nan=False)


class InventoryUpdate(BaseModel):
    quantity: Optional[int] = Field(default=None, ge=0, le=MAX_QUANTITY)
    price: Optional[int] = Field(default=None, ge=0, le=MAX_PRICE)


class AddShopItemPayload(BaseModel):
    item_id: int
    quantity: int = Field(default=1, ge=1, le=MAX_QUANTITY)
    custom_price: Optional[int] = Field(default=None, ge=0, le=MAX_PRICE)
    custom_name: Optional[str] = None
    custom_sub_category: Optional[str] = None


class CreateOrderPayload(BaseModel):
    item_id: int
    customer_name: str = "Партия"
    days_to_deliver: int = Field(default=7, ge=1, le=MAX_DELIVERY_DAYS)
    custom_price: Optional[int] = Field(default=None, ge=0, le=MAX_PRICE)


class ToggleBlacklistPayload(BaseModel):
    item_id: int


class ShopListOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    city: str
    blacklisted_items: Optional[List[int]] = Field(default_factory=list)
