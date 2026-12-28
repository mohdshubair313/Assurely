"""Additive owner-scoped fictional scenario history tables with 90-day retention."""
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "021_scenario_history"
down_revision = "020_life_policy"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "scenario_history_heads",
        sa.Column(
            "owner_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("revision", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint("revision >= 0", name="ck_scenario_history_head_revision"),
    )
    op.create_table(
        "scenario_snapshots",
        sa.Column(
            "owner_id",
            sa.Uuid(),
            sa.ForeignKey("scenario_history_heads.owner_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column(
            "payload_json",
            sa.JSON().with_variant(postgresql.JSONB(), "postgresql"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("version = 1", name="ck_scenario_snapshot_version"),
    )
    op.create_index(
        "ix_scenario_snapshots_expires_at", "scenario_snapshots", ["expires_at"]
    )
    op.create_table(
        "scenario_mutation_receipts",
        sa.Column(
            "owner_id",
            sa.Uuid(),
            sa.ForeignKey("scenario_history_heads.owner_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("request_key", sa.Uuid(), primary_key=True),
        sa.Column("request_digest", sa.String(64), nullable=False),
        sa.Column("resulting_revision", sa.BigInteger(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("resulting_revision >= 0", name="ck_scenario_receipt_revision"),
    )
    op.create_index(
        "ix_scenario_mutation_receipts_expires_at",
        "scenario_mutation_receipts",
        ["expires_at"],
    )


def downgrade() -> None:
    op.execute(
        "DO $$ BEGIN IF EXISTS (SELECT 1 FROM scenario_snapshots) THEN "
        "RAISE EXCEPTION 'Export/delete scenario snapshots before downgrading'; "
        "END IF; END $$"
    )
    op.drop_index(
        "ix_scenario_mutation_receipts_expires_at", table_name="scenario_mutation_receipts"
    )
    op.drop_table("scenario_mutation_receipts")
    op.drop_index("ix_scenario_snapshots_expires_at", table_name="scenario_snapshots")
    op.drop_table("scenario_snapshots")
    op.drop_table("scenario_history_heads")
