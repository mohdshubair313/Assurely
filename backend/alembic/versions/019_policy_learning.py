"""Durable owner-scoped policy learning receipts."""
import sqlalchemy as sa

from alembic import op

revision = "019_policy_learning"
down_revision = "018_customer_policies"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "policy_learning_events",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("policy_id", sa.Uuid(), nullable=False),
        sa.Column(
            "member_id", sa.Uuid(), sa.ForeignKey("customer_policy_members.id"), nullable=False
        ),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("topic", sa.String(30), nullable=False),
        sa.Column("action", sa.String(20), nullable=False),
        sa.Column("turn_id", sa.Uuid(), sa.ForeignKey("customer_policy_turns.id"), nullable=True),
        sa.Column("request_key", sa.Uuid(), nullable=False),
        sa.Column("request_digest", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["policy_id", "owner_id"], ["customer_policies.id", "customer_policies.owner_id"]
        ),
        sa.UniqueConstraint("owner_id", "request_key"),
    )
    op.create_index("ix_learning_scope", "policy_learning_events",
                    ["policy_id", "owner_id", "member_id", "revision", "topic"])


def downgrade() -> None:
    op.drop_index("ix_learning_scope", table_name="policy_learning_events")
    op.drop_table("policy_learning_events")
