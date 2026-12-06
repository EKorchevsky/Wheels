from datetime import datetime
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

Orientation = Literal["flat", "pointy"]

MAX_DIM = 20000


class GridParams(BaseModel):
    orientation: Orientation = "flat"
    hex_radius_px: float = Field(64.0, ge=2, le=5000)
    offset_x: float = Field(0.0, ge=-100000, le=100000)
    offset_y: float = Field(0.0, ge=-100000, le=100000)
    zoom_threshold: float = Field(1.15, gt=0, le=50)


class MapCreate(GridParams):
    name: str = Field(..., min_length=1, max_length=200)
    image_width: int = Field(2000, ge=100, le=MAX_DIM)
    image_height: int = Field(1500, ge=100, le=MAX_DIM)


class MapUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    orientation: Optional[Orientation] = None
    hex_radius_px: Optional[float] = Field(None, ge=2, le=5000)
    offset_x: Optional[float] = Field(None, ge=-100000, le=100000)
    offset_y: Optional[float] = Field(None, ge=-100000, le=100000)
    zoom_threshold: Optional[float] = Field(None, gt=0, le=50)


class HexCellOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    map_id: int
    scale: str
    q: int
    r: int
    region_name: Optional[str] = None
    tier: Optional[int] = None
    biome: Optional[str] = None
    danger_level: Optional[str] = None
    encounter_table_id: Optional[int] = None
    discovery_status: str = "unknown"
    notes_public: Optional[str] = None
    notes_dm: Optional[str] = None


CellScale = Literal["12m", "6m"]
DiscoveryStatus = Literal["unknown", "rumored", "explored", "cleared"]
DangerLevel = Literal["safe", "borderland", "dangerous", "deadly"]


class HexCellUpsert(BaseModel):
    region_name: Optional[str] = Field(None, max_length=200)
    tier: Optional[int] = Field(None, ge=1, le=4)
    biome: Optional[str] = Field(None, max_length=100)
    danger_level: Optional[DangerLevel] = None
    encounter_table_id: Optional[int] = None
    discovery_status: DiscoveryStatus = "unknown"
    notes_public: Optional[str] = Field(None, max_length=20000)
    notes_dm: Optional[str] = Field(None, max_length=20000)


class MapOut(GridParams):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    image_url: Optional[str] = None
    image_width: int
    image_height: int
    party_q6: Optional[int] = None
    party_r6: Optional[int] = None
    travel_day: int = 1
    created_at: Optional[datetime] = None


class MapDetail(MapOut):
    cells: List[HexCellOut] = []
