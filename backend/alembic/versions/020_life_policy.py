"""Explicit private-policy product identity, preserving existing health records."""
import sqlalchemy as sa

from alembic import op

revision = "020_life_policy"
down_revision = "019_policy_learning"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("customer_policies", sa.Column(
        "product_kind", sa.String(10), nullable=False, server_default="health"
    ))
    op.add_column("customer_policies", sa.Column("product_uin", sa.String(80), nullable=True))
    op.add_column("customer_policies", sa.Column("wording_version", sa.String(100), nullable=True))
    op.add_column("customer_policies", sa.Column("selected_option", sa.String(150), nullable=True))
    op.create_check_constraint(
        "ck_customer_policy_kind", "customer_policies", "product_kind IN ('health', 'life')"
    )
    op.create_check_constraint(
        "ck_customer_policy_product_identity", "customer_policies",
        "(product_kind = 'health' AND product_uin IS NULL AND wording_version IS NULL "
        "AND selected_option IS NULL) OR (product_kind = 'life' AND product_uin IS NOT NULL "
        "AND wording_version IS NOT NULL AND selected_option IS NOT NULL AND employer = false)",
    )


def downgrade() -> None:
    # Never erase product identity on a populated life-policy database.
    op.execute("DO $$ BEGIN IF EXISTS (SELECT 1 FROM customer_policies "
               "WHERE product_kind = 'life') THEN RAISE EXCEPTION "
               "'Archive/export life records before downgrading product identity'; END IF; END $$")
    op.drop_constraint("ck_customer_policy_product_identity", "customer_policies", type_="check")
    op.drop_constraint("ck_customer_policy_kind", "customer_policies", type_="check")
    op.drop_column("customer_policies", "selected_option")
    op.drop_column("customer_policies", "wording_version")
    op.drop_column("customer_policies", "product_uin")
    op.drop_column("customer_policies", "product_kind")
