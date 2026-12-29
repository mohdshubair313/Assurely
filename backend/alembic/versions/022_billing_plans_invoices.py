"""Additive billing plan catalog columns, invoices, and cancel/refund action receipts."""

import sqlalchemy as sa

from alembic import op

revision = "022_billing_plans_invoices"
down_revision = "021_scenario_history"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "voice_subscriptions", sa.Column("plan_code", sa.String(length=40), nullable=True)
    )
    op.add_column(
        "voice_subscriptions",
        sa.Column("currency", sa.String(length=3), nullable=True, server_default="INR"),
    )
    op.add_column(
        "voice_subscriptions", sa.Column("amount_minor", sa.Integer(), nullable=True)
    )
    op.add_column(
        "voice_subscriptions", sa.Column("daily_seconds_cap", sa.Integer(), nullable=True)
    )
    op.add_column(
        "voice_subscriptions",
        sa.Column("razorpay_payment_id", sa.String(length=120), nullable=True),
    )
    op.add_column(
        "voice_subscriptions",
        sa.Column("cancel_requested_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "voice_subscriptions", sa.Column("refund_status", sa.String(length=30), nullable=True)
    )
    op.add_column(
        "voice_subscriptions",
        sa.Column(
            "test_mode", sa.Boolean(), nullable=False, server_default=sa.text("true")
        ),
    )

    op.create_table(
        "voice_invoices",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("invoice_number", sa.String(length=60), nullable=False, unique=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("subscription_id", sa.String(length=120), nullable=False),
        sa.Column("payment_id", sa.String(length=120), nullable=True, unique=True),
        sa.Column("plan_code", sa.String(length=40), nullable=False),
        sa.Column("plan_name", sa.String(length=80), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False, server_default="INR"),
        sa.Column("subtotal_minor", sa.Integer(), nullable=False),
        sa.Column("tax_minor", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("total_minor", sa.Integer(), nullable=False),
        sa.Column("tax_label", sa.String(length=80), nullable=False),
        sa.Column("status", sa.String(length=30), nullable=False, server_default="paid"),
        sa.Column(
            "test_mode", sa.Boolean(), nullable=False, server_default=sa.text("true")
        ),
        sa.Column("period_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("period_end", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "issued_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("refund_id", sa.String(length=120), nullable=True),
        sa.Column("refunded_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "subtotal_minor >= 0 AND tax_minor >= 0 AND total_minor = subtotal_minor + tax_minor",
            name="ck_voice_invoice_totals",
        ),
        sa.CheckConstraint("period_end > period_start", name="ck_voice_invoice_period"),
    )
    op.create_index("ix_voice_invoices_user_id", "voice_invoices", ["user_id"])
    op.create_index(
        "ix_voice_invoices_subscription_id", "voice_invoices", ["subscription_id"]
    )

    op.create_table(
        "billing_action_receipts",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("request_key", sa.Uuid(), nullable=False),
        sa.Column("subscription_id", sa.String(length=120), nullable=False),
        sa.Column("action", sa.String(length=30), nullable=False),
        sa.Column("status", sa.String(length=30), nullable=False),
        sa.Column("external_ref", sa.String(length=120), nullable=True),
        sa.Column("reason", sa.String(length=240), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint("user_id", "request_key", name="uq_billing_action_request"),
        sa.CheckConstraint("action IN ('cancel','refund')", name="ck_billing_action_kind"),
    )


def downgrade() -> None:
    op.execute(
        "DO $$ BEGIN IF EXISTS (SELECT 1 FROM voice_invoices) "
        "OR EXISTS (SELECT 1 FROM billing_action_receipts) THEN "
        "RAISE EXCEPTION 'Archive invoices and billing receipts before downgrading'; "
        "END IF; END $$"
    )
    op.drop_table("billing_action_receipts")
    op.drop_index("ix_voice_invoices_subscription_id", table_name="voice_invoices")
    op.drop_index("ix_voice_invoices_user_id", table_name="voice_invoices")
    op.drop_table("voice_invoices")
    for col in (
        "test_mode",
        "refund_status",
        "cancel_requested_at",
        "razorpay_payment_id",
        "daily_seconds_cap",
        "amount_minor",
        "currency",
        "plan_code",
    ):
        op.drop_column("voice_subscriptions", col)
