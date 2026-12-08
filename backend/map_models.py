from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
    false,
    func,
)
from sqlalchemy.orm import relationship

from backend.database import Base


class HexMap(Base):
    __tablename__ = "hex_maps"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    image_url = Column(String, nullable=True)
    image_width = Column(Integer, nullable=False, default=2000, server_default="2000")
    image_height = Column(Integer, nullable=False, default=1500, server_default="1500")

    # Сетка: R12 = hex_radius_px, R24 = 2 * hex_radius_px, R6 = hex_radius_px / 2, общий якорь (offset_x, offset_y)
    orientation = Column(String, nullable=False, default="flat", server_default="flat")
    hex_radius_px = Column(Float, nullable=False, default=64.0, server_default="64")
    offset_x = Column(Float, nullable=False, default=0.0, server_default="0")
    offset_y = Column(Float, nullable=False, default=0.0, server_default="0")
    zoom_threshold = Column(Float, nullable=False, default=1.15, server_default="1.15")

    # Задел под трекер партии
    party_q6 = Column(Integer, nullable=True)
    party_r6 = Column(Integer, nullable=True)
    travel_day = Column(Integer, nullable=False, default=1, server_default="1")

    # Правила хекскроула и состояние пульта (None у старых карт -> дефолты в схеме)
    ruleset_config = Column(JSON, nullable=True)
    watch_state = Column(JSON, nullable=True)

    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    cells = relationship(
        "HexCell",
        back_populates="map",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="(HexCell.scale, HexCell.q, HexCell.r)",
    )


class HexCell(Base):
    """Sparse storage: строка существует только у изменённых гексов."""

    __tablename__ = "hex_cells"
    __table_args__ = (UniqueConstraint("map_id", "scale", "q", "r", name="uq_hex_cells_coord"),)

    id = Column(Integer, primary_key=True)
    map_id = Column(Integer, ForeignKey("hex_maps.id", ondelete="CASCADE"), nullable=False, index=True)
    scale = Column(String, nullable=False)  # "24m" | "12m" | "6m"
    q = Column(Integer, nullable=False)
    r = Column(Integer, nullable=False)

    region_name = Column(String, nullable=True)
    tier = Column(Integer, nullable=True)
    biome = Column(String, nullable=True)
    danger_level = Column(String, nullable=True)
    encounter_table_id = Column(
        Integer, ForeignKey("encounter_tables.id", ondelete="SET NULL"), nullable=True, index=True
    )
    discovery_status = Column(String, nullable=False, default="unknown", server_default="unknown")
    notes_public = Column(Text, nullable=True)
    notes_dm = Column(Text, nullable=True)
    has_road = Column(Boolean, nullable=False, default=False, server_default=false())

    map = relationship("HexMap", back_populates="cells")
