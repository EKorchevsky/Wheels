"""Конструктор энкаунтеров: монстры и таблицы случайных встреч

Revision ID: 0003
Revises: 0002
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

JSONType = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def upgrade() -> None:
    op.create_table(
        "monsters",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("source", sa.String(), nullable=False),
        sa.Column("page", sa.Integer(), nullable=True),
        sa.Column("cr", sa.String(), nullable=False),
        sa.Column("cr_numeric", sa.Float(), nullable=False),
        sa.Column("xp", sa.Integer(), nullable=False),
        sa.Column("xp_lair", sa.Integer(), nullable=True),
        sa.Column("creature_type", sa.String(), nullable=False),
        sa.Column("creature_tags", JSONType, nullable=False),
        sa.Column("size", sa.String(), nullable=False),
        sa.Column("alignment", JSONType, nullable=False),
        sa.Column("ac", sa.Integer(), nullable=True),
        sa.Column("hp_avg", sa.Integer(), nullable=True),
        sa.Column("environment", JSONType, nullable=False),
        sa.Column("treasure", JSONType, nullable=False),
        sa.Column("group_name", sa.String(), nullable=True),
        sa.Column("is_legendary", sa.Boolean(), nullable=False),
        sa.Column("has_lair", sa.Boolean(), nullable=False),
        sa.Column("has_spellcasting", sa.Boolean(), nullable=False),
        sa.Column("can_fly", sa.Boolean(), nullable=False),
        sa.Column("can_swim", sa.Boolean(), nullable=False),
        sa.Column("can_burrow", sa.Boolean(), nullable=False),
        sa.Column("combat_tags", JSONType, nullable=False),
        sa.Column("statblock", JSONType, nullable=False),
    )
    op.create_index("ix_monsters_name_source", "monsters", ["name", "source"], unique=True)
    for column in ("cr_numeric", "xp", "creature_type"):
        op.create_index(f"ix_monsters_{column}", "monsters", [column])

    op.create_table(
        "encounter_tables",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("table_type", sa.String(), nullable=False),
        sa.Column("dice_formula", sa.String(), nullable=False),
        sa.Column("environment", sa.String(), nullable=True),
        sa.Column("party_size", sa.Integer(), nullable=False),
        sa.Column("party_level", sa.Integer(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )

    op.create_table(
        "encounter_entries",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "table_id",
            sa.Integer(),
            sa.ForeignKey("encounter_tables.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("roll_min", sa.Integer(), nullable=False),
        sa.Column("roll_max", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(), nullable=True),
        sa.Column("is_empty", sa.Boolean(), nullable=False),
        sa.Column("is_locked", sa.Boolean(), nullable=False),
        sa.Column("target_difficulty", sa.String(), nullable=True),
        sa.Column("condition_tag", sa.String(), nullable=True),
        sa.Column("situations", JSONType, nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
    )
    op.create_index("ix_encounter_entries_table_id", "encounter_entries", ["table_id"])

    op.create_table(
        "encounter_entry_monsters",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "entry_id",
            sa.Integer(),
            sa.ForeignKey("encounter_entries.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "monster_id",
            sa.Integer(),
            sa.ForeignKey("monsters.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("count_formula", sa.String(), nullable=False),
        sa.Column("in_lair", sa.Boolean(), nullable=False),
    )
    for column in ("entry_id", "monster_id"):
        op.create_index(
            f"ix_encounter_entry_monsters_{column}", "encounter_entry_monsters", [column]
        )


def downgrade() -> None:
    # Индексы удаляются вместе с таблицами
    op.drop_table("encounter_entry_monsters")
    op.drop_table("encounter_entries")
    op.drop_table("encounter_tables")
    op.drop_table("monsters")
