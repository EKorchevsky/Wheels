"""Карта / Гексы: hex_maps и hex_cells

Revision ID: 0005
Revises: 0004
"""
from alembic import op
import sqlalchemy as sa

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hex_maps",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("image_url", sa.String(), nullable=True),
        sa.Column("image_width", sa.Integer(), nullable=False, server_default="2000"),
        sa.Column("image_height", sa.Integer(), nullable=False, server_default="1500"),
        sa.Column("orientation", sa.String(), nullable=False, server_default="flat"),
        sa.Column("hex_radius_px", sa.Float(), nullable=False, server_default="64"),
        sa.Column("offset_x", sa.Float(), nullable=False, server_default="0"),
        sa.Column("offset_y", sa.Float(), nullable=False, server_default="0"),
        sa.Column("zoom_threshold", sa.Float(), nullable=False, server_default="1.15"),
        sa.Column("party_q6", sa.Integer(), nullable=True),
        sa.Column("party_r6", sa.Integer(), nullable=True),
        sa.Column("travel_day", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_table(
        "hex_cells",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("map_id", sa.Integer(), sa.ForeignKey("hex_maps.id", ondelete="CASCADE"), nullable=False),
        sa.Column("scale", sa.String(), nullable=False),
        sa.Column("q", sa.Integer(), nullable=False),
        sa.Column("r", sa.Integer(), nullable=False),
        sa.Column("region_name", sa.String(), nullable=True),
        sa.Column("tier", sa.Integer(), nullable=True),
        sa.Column("biome", sa.String(), nullable=True),
        sa.Column("danger_level", sa.String(), nullable=True),
        sa.Column(
            "encounter_table_id",
            sa.Integer(),
            sa.ForeignKey("encounter_tables.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("discovery_status", sa.String(), nullable=False, server_default="unknown"),
        sa.Column("notes_public", sa.Text(), nullable=True),
        sa.Column("notes_dm", sa.Text(), nullable=True),
        sa.UniqueConstraint("map_id", "scale", "q", "r", name="uq_hex_cells_coord"),
    )
    op.create_index("ix_hex_cells_map_id", "hex_cells", ["map_id"])
    op.create_index("ix_hex_cells_encounter_table_id", "hex_cells", ["encounter_table_id"])


def downgrade() -> None:
    op.drop_table("hex_cells")
    op.drop_table("hex_maps")
