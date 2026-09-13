from datetime import date
from pydantic import BaseModel, field_validator, model_validator
from typing import List, Optional, Dict

ITEM_TAXONOMY: Dict[str, List[str]] = {
    "Оружие": [
        "Боевой молот", "Боевой топор", "Булава", "Вязанка дротиков", "Глефа",
        "Двуручный меч", "Длинный лук", "Длинный меч", "Дротик", "Кинжал",
        "Короткий лук", "Короткий меч", "Копье", "Легкий арбалет", "Молот",
        "Пика", "Полуторный меч", "Рапира", "Секира", "Тяжёлый арбалет",
        "Трезубец", "Цеп"
    ],
    "Броня": [
        "Стеганый доспех", "Кожаный доспех", "Проклепанная кожа",
        "Шкурный доспех", "Кольчужная рубаха", "Чешуйчатый доспех", "Кираса", "Полулаты",
        "Кольчужный доспех", "Наборный доспех", "Латы"
    ],
    "Щит": [],  # Подтипы убраны
    "Зелья": [],
    "Свитки": [],
    "Чудесные предметы": [],
    "Посохи": [],
    "Волшебные палочки": [],
    "Кольца": []
}

ALLOWED_RARITIES = ["Обычный", "Необычный", "Редкий", "Очень редкий", "Легендарный"]

class ItemCreate(BaseModel):
    name: str
    source_url: Optional[str] = None
    category: str
    sub_category: Optional[str] = None
    rarity: str = "Обычный"
    is_consumable: bool = False
    base_price: int = 50
    is_template: bool = False

    @field_validator("category")
    @classmethod
    def validate_category(cls, v: str) -> str:
        if v not in ITEM_TAXONOMY:
            raise ValueError(f"Неизвестная категория '{v}'. Разрешены: {list(ITEM_TAXONOMY.keys())}")
        return v

    @field_validator("rarity")
    @classmethod
    def validate_rarity(cls, v: str) -> str:
        if v not in ALLOWED_RARITIES:
            raise ValueError(f"Неизвестная редкость '{v}'. Разрешены: {ALLOWED_RARITIES}")
        return v

    @model_validator(mode="after")
    def validate_sub_category(self):
        if not self.sub_category:
            if not self.is_template and self.category in ["Оружие", "Броня"]:
                raise ValueError(f"Для '{self.category}' обязателен подтип.")
            self.sub_category = None
            return self

        allowed_subs = ITEM_TAXONOMY.get(self.category, [])
        
        if self.is_template:
            # Парсим строку "Латы, Кираса" и проверяем каждый элемент
            subs = [s.strip() for s in self.sub_category.split(",") if s.strip()]
            for s in subs:
                if s not in allowed_subs:
                    raise ValueError(f"Подтип '{s}' недопустим. Разрешены: {allowed_subs}")
            # Сохраняем чистую строку без лишних пробелов
            self.sub_category = ", ".join(subs)
        else:
            # Обычный предмет может иметь строго один подтип
            if self.sub_category not in allowed_subs:
                raise ValueError(f"Подтип '{self.sub_category}' недопустим. Разрешены: {allowed_subs}")
        
        return self

class ShopCreate(BaseModel):
    name: str
    city: str
    total_slots: Optional[int] = 12
    price_multiplier: Optional[float] = 1.0
    start_date: Optional[date] = None
    supply_interval_days: Optional[int] = 7
    consumable_ratio: Optional[int] = 30  # <-- Добавь эту строчку
    allowed_categories: Optional[List[str]] = None
    ratio_consumables_x: Optional[int] = None
    ratio_consumables_y: Optional[int] = None
    ratio_scrolls_x: Optional[int] = None
    ratio_potions_y: Optional[int] = None
    can_custom_order: Optional[bool] = True
    supply_days_min: Optional[int] = 3
    supply_days_max: Optional[int] = 7
    blacklisted_items: Optional[List[int]] = []

class Config:
    extra = "ignore"  # Игнорировать любые лишние поля, чтобы Pydantic не падал

class ShopUpdatePrice(BaseModel):
    price_multiplier: float

class InventoryUpdate(BaseModel):
    quantity: Optional[int] = None
    price: Optional[int] = None

class ShopListOut(BaseModel):
    id: int
    name: str
    city: str
    blacklisted_items: Optional[List[int]] = []

    class Config:
        from_attributes = True