import re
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
        "Алебарда", "Боевая кирка", "Боевой посох", "Дубинка", "Кнут",
        "Метательное копьё", "Моргенштерн", "Мушкет", "Палица", "Пистоль",
        "Праща", "Серп", "Скимитар",
    ],
    "Броня": [
        "Стеганый доспех", "Кожаный доспех", "Проклепанная кожа",
        "Шкурный доспех", "Кольчужная рубаха", "Чешуйчатый доспех", "Кираса", "Полулаты",
        "Кольчужный доспех", "Наборный доспех", "Латы",
    ],
    "Щит": [],
    "Боеприпасы": ["Стрела", "Болт", "Пуля для пращи", "Игла для духовой трубки"],
    "Зелья": [],
    "Свитки": [],
    "Чудесные предметы": ["Инструмент", "Татуировка", "Священный символ"],
    "Посохи": [],
    "Волшебные палочки": [],
    "Кольца": [],
}

# Категории каталога без своей записи в ITEM_TAXONOMY → ближайшая существующая
CATEGORY_ALIASES: Dict[str, str] = {"Жезлы": "Чудесные предметы"}

# Написания из каталогов → подтип из ITEM_TAXONOMY (ключи в нижнем регистре, «ё» = «е»)
SUBTYPE_ALIASES: Dict[str, str] = {
    "кожаный": "Кожаный доспех",
    "проклепанный кожаный": "Проклепанная кожа",
    "проклепанный кожаный доспех": "Проклепанная кожа",
    "чешуйчатый": "Чешуйчатый доспех",
    "латный доспех": "Латы",
    "кольчуга": "Кольчужный доспех",
    "боеприпас для пращи": "Пуля для пращи",
}

# Классы брони и «Любой меч»-подобные группы → конкретные подтипы
_ARMOR_CLASSES: Dict[str, List[str]] = {
    "легкий": ["Стеганый доспех", "Кожаный доспех", "Проклепанная кожа"],
    "средний": ["Шкурный доспех", "Кольчужная рубаха", "Чешуйчатый доспех", "Кираса", "Полулаты"],
    "тяжелый": ["Кольчужный доспех", "Наборный доспех", "Латы"],
}
_WEAPON_GROUPS: Dict[str, List[str]] = {
    "меч": ["Двуручный меч", "Длинный меч", "Короткий меч", "Полуторный меч", "Рапира", "Скимитар"],
    "лук": ["Длинный лук", "Короткий лук"],
    "топор": ["Боевой топор", "Секира"],
    "арбалет": ["Легкий арбалет", "Тяжёлый арбалет"],
}


# Описательные слова каталога без конкретного подтипа → «любой подтип»
_ANY_WORDS = {
    "простое", "воинское", "воинское рукопашное", "рукопашное",
    "боеприпас", "боеприпасы", "огнестрельное",
}


def _fold(text: str) -> str:
    return text.strip().lower().replace("ё", "е")


def expand_template_subtypes(category: str, raw: Optional[str]) -> Optional[str]:
    """Приводит подтип DMG-шаблона к списку существующих подтипов через запятую.

    «А или Б» → «А, Б»; «Любой Тяжёлый» → все тяжёлые доспехи; «кроме Шкурного» —
    исключение; «Любое …» без конкретики → None (любой подтип категории).
    Нераспознанное значение сохраняется как есть — его отклонит валидатор.
    """
    if not raw or not raw.strip():
        return None
    allowed = ITEM_TAXONOMY.get(category, [])
    by_fold = {_fold(x): x for x in allowed}
    chosen: List[str] = []
    excluded: List[str] = []
    unknown: List[str] = []
    any_subtype = False

    for chunk in re.split(r",|\s+или\s+", raw):
        token = _fold(chunk)
        if not token:
            continue
        if token.startswith("кроме "):
            word = _fold(token[6:])
            stem = word[: max(4, len(word) - 3)]  # «шкурного» → «шкурн»
            excluded.extend(x for x in allowed if _fold(x).startswith(stem))
            continue
        key = token
        for prefix in ("любой ", "любое ", "любые "):
            if key.startswith(prefix):
                key = key[len(prefix):]
                break
        found: Optional[List[str]] = None
        if token in by_fold:
            found = [by_fold[token]]
        elif token in SUBTYPE_ALIASES:
            found = [SUBTYPE_ALIASES[token]]
        elif category == "Броня" and key in _ARMOR_CLASSES:
            found = _ARMOR_CLASSES[key]
        elif category == "Оружие" and key in _WEAPON_GROUPS:
            found = _WEAPON_GROUPS[key]
        elif token in ("любой", "любое", "любые") or key in _ANY_WORDS or token in _ANY_WORDS or any(w in token for w in ("свойств", "наносящ", "оружие", "боеприпас")):
            any_subtype = True
            continue
        if found is None:
            unknown.append(chunk.strip())
        else:
            chosen.extend(found)

    if unknown:
        return ", ".join(dict.fromkeys(unknown))
    if any_subtype and not chosen:
        return None
    # «кроме Шкурного» без явного выбора — все подтипы категории, кроме исключённых
    pool = chosen or (list(allowed) if excluded else [])
    pool = [x for x in dict.fromkeys(pool) if x not in excluded]
    return ", ".join(pool) or None


ALLOWED_RARITIES = ["Обычный", "Необычный", "Редкий", "Очень редкий", "Легендарный"]

# Верхние границы подобраны так, чтобы расчёты цен (наценка, разброс каравана,
# пересчёт при смене множителя) не переполняли INTEGER в PostgreSQL.
MAX_PRICE = 1_000_000
MAX_PRICE_MULTIPLIER = 100.0
MAX_QUANTITY = 10_000
MAX_DELIVERY_DAYS = 3650
MAX_ORDER_SPEED_MULTIPLIER = 10.0
MAX_RARITY_WEIGHT = 1_000_000


# Каноническое русское название школы → английское название и код 5e.tools
SPELL_SCHOOLS: Dict[str, tuple] = {
    "Воплощение": ("evocation", "v"),
    "Вызов": ("conjuration", "c"),
    "Иллюзия": ("illusion", "i"),
    "Некромантия": ("necromancy", "n"),
    "Ограждение": ("abjuration", "a"),
    "Очарование": ("enchantment", "e"),
    "Преобразование": ("transmutation", "t"),
    "Прорицание": ("divination", "d"),
}
_SCHOOL_ALIASES = {
    alias: school
    for school, aliases in SPELL_SCHOOLS.items()
    for alias in (school.lower(), *aliases)
}


def normalize_school(value: Optional[str]) -> Optional[str]:
    """Приводит школу к русскому названию; незнакомое значение оставляет как есть."""
    text = (value or "").strip()
    if not text:
        return None
    return _SCHOOL_ALIASES.get(text.lower(), text)


class SpellCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    level: int = Field(ge=0, le=9)
    school: Optional[str] = None
    description: Optional[str] = None
    source_url: Optional[str] = None

    @field_validator(
        "name", "school", "description", "source_url", mode="before",
    )
    @classmethod
    def clean_text(cls, v):
        if not isinstance(v, str):
            return v
        if "\x00" in v:
            raise ValueError("Недопустимый символ NUL в строке")
        return v.strip() or None

    @field_validator("school")
    @classmethod
    def canonical_school(cls, v: Optional[str]) -> Optional[str]:
        return normalize_school(v)


class SpellOut(SpellCreate):
    model_config = ConfigDict(from_attributes=True)

    id: int


class ItemCreate(BaseModel):
    name: str = Field(min_length=1)
    source_url: Optional[str] = None
    category: str
    sub_category: Optional[str] = None
    rarity: str = "Обычный"
    is_consumable: bool = False
    base_price: int = Field(default=50, ge=1, le=MAX_PRICE)
    is_template: bool = False
    is_enspelled: bool = False
    enspelled_schools: Optional[List[str]] = None
    enspelled_levels: Optional[List[int]] = None

    @field_validator("enspelled_schools")
    @classmethod
    def validate_schools(cls, v: Optional[List[str]]) -> Optional[List[str]]:
        schools = list(dict.fromkeys(filter(None, map(normalize_school, v or []))))
        unknown = [s for s in schools if s not in SPELL_SCHOOLS]
        if unknown:
            raise ValueError(f"Неизвестные школы: {unknown}")
        return schools or None

    @field_validator("enspelled_levels")
    @classmethod
    def validate_levels(cls, v: Optional[List[int]]) -> Optional[List[int]]:
        if any(not 0 <= level <= 9 for level in v or []):
            raise ValueError("Круг заклинания должен быть от 0 до 9")
        return sorted(set(v or [])) or None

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
        v = CATEGORY_ALIASES.get(v, v)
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
        by_fold = {_fold(x): x for x in allowed_subs}

        if self.is_template:
            expanded = expand_template_subtypes(self.category, self.sub_category)
            subs = [x.strip() for x in (expanded or "").split(",") if x.strip()]
            for sub in subs:
                if sub not in allowed_subs:
                    raise ValueError(f"Подтип '{sub}' недопустим. Разрешены: {allowed_subs}")
            self.sub_category = ", ".join(subs) or None
        else:
            canonical = by_fold.get(_fold(self.sub_category)) or SUBTYPE_ALIASES.get(
                _fold(self.sub_category)
            )
            if canonical not in allowed_subs and self.category not in ("Оружие", "Броня"):
                # «Любые боеприпасы» и т. п. у обычного предмета — подтипа нет
                if expand_template_subtypes(self.category, self.sub_category) is None:
                    self.sub_category = None
                    return self
            if canonical not in allowed_subs:
                raise ValueError(
                    f"Подтип '{self.sub_category}' недопустим. Разрешены: {allowed_subs}"
                )
            self.sub_category = canonical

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
    is_enspelled: Optional[bool] = None
    enspelled_schools: Optional[List[str]] = None
    enspelled_levels: Optional[List[int]] = None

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


class BaseShelfEntry(BaseModel):
    item_id: int
    min_qty: int = Field(default=1, ge=1, le=MAX_QUANTITY)
    max_qty: int = Field(default=1, ge=1, le=MAX_QUANTITY)

    @model_validator(mode="after")
    def validate_range(self):
        if self.max_qty < self.min_qty:
            raise ValueError("Максимум базовой полки меньше минимума")
        return self


class ShopSettings(BaseModel):
    """Все настраиваемые параметры лавки: общие для создания и редактирования."""

    model_config = ConfigDict(extra="ignore")

    name: str
    city: str
    total_slots: int = Field(default=12, ge=1, le=100)
    price_multiplier: float = Field(
        default=1.0, ge=0.1, le=MAX_PRICE_MULTIPLIER, allow_inf_nan=False
    )
    supply_interval_days: int = Field(default=7, ge=1, le=365)
    consumable_ratio: int = Field(default=30, ge=0, le=100)
    allowed_categories: Optional[List[str]] = None
    blacklisted_items: List[int] = Field(default_factory=list)
    base_shelf: List[BaseShelfEntry] = Field(default_factory=list, max_length=100)
    whitelist: List[int] = Field(default_factory=list, max_length=1000)
    price_limit: Optional[float] = Field(default=None, ge=0, le=MAX_PRICE, allow_inf_nan=False)
    order_speed_multiplier: float = Field(
        default=1.0, ge=0.1, le=MAX_ORDER_SPEED_MULTIPLIER, allow_inf_nan=False
    )
    rarity_weights: Optional[Dict[str, float]] = None

    @field_validator("rarity_weights")
    @classmethod
    def valid_rarity_weights(cls, v: Optional[Dict[str, float]]) -> Optional[Dict[str, float]]:
        for rarity, weight in (v or {}).items():
            if rarity not in ALLOWED_RARITIES:
                raise ValueError(f"Неизвестная редкость '{rarity}'. Разрешены: {ALLOWED_RARITIES}")
            if not 0 <= weight <= MAX_RARITY_WEIGHT:
                raise ValueError(f"Вес редкости должен быть от 0 до {MAX_RARITY_WEIGHT}")
        return v

    @field_validator("base_shelf")
    @classmethod
    def unique_base_shelf(cls, v: List[BaseShelfEntry]) -> List[BaseShelfEntry]:
        if len({entry.item_id for entry in v}) != len(v):
            raise ValueError("Предмет указан на базовой полке дважды")
        return v

    @field_validator("whitelist")
    @classmethod
    def unique_whitelist(cls, v: List[int]) -> List[int]:
        return list(dict.fromkeys(v))


class ShopCreate(ShopSettings):
    start_date: Optional[date] = None


class ShopUpdatePrice(BaseModel):
    price_multiplier: float = Field(ge=0.1, le=MAX_PRICE_MULTIPLIER, allow_inf_nan=False)


class InventoryUpdate(BaseModel):
    quantity: Optional[int] = Field(default=None, ge=0, le=MAX_QUANTITY)
    price: Optional[int] = Field(default=None, ge=0, le=MAX_PRICE)
    is_pinned: Optional[bool] = None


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
