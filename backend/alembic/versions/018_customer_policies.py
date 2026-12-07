"""Owner-scoped documents and reviewed private policy terms."""

import sqlalchemy as sa

from alembic import op

revision = "018_customer_policies"
down_revision = "017_voice_byol_turns"
branch_labels = None
depends_on = None

LEGACY_CHECK = (
    "(record_kind = 'legacy' AND policy_document_id IS NOT NULL "
    "AND effective_date IS NOT NULL AND publication_digest IS NULL "
    "AND reviewed_facts_json IS NULL) OR "
    "(record_kind = 'reviewed_v1' AND policy_document_id IS NULL "
    "AND effective_date IS NULL AND expiry_date IS NULL AND publication_digest IS NOT NULL "
    "AND version_hash = publication_digest AND reviewed_facts_json IS NOT NULL "
    "AND sum_insured_min IS NULL AND sum_insured_max IS NULL "
    "AND entry_age_min IS NULL AND entry_age_max IS NULL "
    "AND waiting_period_days_preexisting IS NULL AND exclusions_json IS NULL "
    "AND premium_rate_table_json IS NULL)"
)


TABLE_SQL = (
    (
        """CREATE TABLE customer_policies (
id UUID NOT NULL,
owner_id UUID NOT NULL,
request_key UUID NOT NULL,
name VARCHAR(100) NOT NULL,
employer BOOLEAN NOT NULL,
revision INTEGER NOT NULL,
consent_version VARCHAR(40) NOT NULL,
archived BOOLEAN NOT NULL,
created_at TIMESTAMP WITH TIME ZONE NOT NULL,
PRIMARY KEY (id),
UNIQUE (id, owner_id),
UNIQUE (owner_id, request_key),
FOREIGN KEY(owner_id) REFERENCES users (id)
)""",
        """CREATE INDEX ix_customer_policies_owner_id ON customer_policies (owner_id)""",
    ),
    (
        """CREATE TABLE customer_policy_documents (
id UUID NOT NULL,
policy_id UUID NOT NULL,
owner_id UUID NOT NULL,
request_key UUID NOT NULL,
kind VARCHAR(20) NOT NULL,
filename VARCHAR(120) NOT NULL,
sha256 VARCHAR(64) NOT NULL,
content BYTEA NOT NULL,
state VARCHAR(20) NOT NULL,
pages JSON NOT NULL,
candidates JSON NOT NULL,
failure VARCHAR(80),
attempts INTEGER NOT NULL,
processing_started_at TIMESTAMP WITH TIME ZONE,
created_at TIMESTAMP WITH TIME ZONE NOT NULL,
PRIMARY KEY (id),
FOREIGN KEY(policy_id, owner_id) REFERENCES customer_policies (id, owner_id),
UNIQUE (owner_id, request_key)
)""",
        """CREATE INDEX ix_customer_policy_documents_owner_id
ON customer_policy_documents (owner_id)""",
        """CREATE INDEX ix_customer_policy_documents_policy_id ON customer_policy_documents
(policy_id)""",
    ),
    (
        """CREATE TABLE customer_policy_members (
id UUID NOT NULL,
policy_id UUID NOT NULL,
owner_id UUID NOT NULL,
request_key UUID NOT NULL,
name VARCHAR(80) NOT NULL,
details JSON NOT NULL,
PRIMARY KEY (id),
FOREIGN KEY(policy_id, owner_id) REFERENCES customer_policies (id, owner_id),
UNIQUE (owner_id, request_key)
)""",
        """CREATE INDEX ix_customer_policy_members_owner_id
ON customer_policy_members (owner_id)""",
        """CREATE INDEX ix_customer_policy_members_policy_id
ON customer_policy_members (policy_id)""",
    ),
    (
        """CREATE TABLE customer_policy_turns (
id UUID NOT NULL,
policy_id UUID NOT NULL,
owner_id UUID NOT NULL,
member_id UUID NOT NULL,
request_key UUID NOT NULL,
request_digest VARCHAR(64) NOT NULL,
question VARCHAR(4000) NOT NULL,
topic VARCHAR(30) NOT NULL,
inputs JSON NOT NULL,
response JSON NOT NULL,
created_at TIMESTAMP WITH TIME ZONE NOT NULL,
PRIMARY KEY (id),
FOREIGN KEY(policy_id, owner_id) REFERENCES customer_policies (id, owner_id),
UNIQUE (owner_id, request_key),
FOREIGN KEY(member_id) REFERENCES customer_policy_members (id)
)""",
        """CREATE INDEX ix_customer_policy_turns_owner_id ON customer_policy_turns (owner_id)""",
        """CREATE INDEX ix_customer_policy_turns_policy_id ON customer_policy_turns (policy_id)""",
    ),
    (
        """CREATE TABLE customer_policy_reviews (
id UUID NOT NULL,
policy_id UUID NOT NULL,
owner_id UUID NOT NULL,
revision INTEGER NOT NULL,
state VARCHAR(20) NOT NULL,
assigned_reviewer UUID,
terms_id UUID,
expires_at TIMESTAMP WITH TIME ZONE,
created_at TIMESTAMP WITH TIME ZONE NOT NULL,
PRIMARY KEY (id),
UNIQUE (policy_id, revision),
FOREIGN KEY(policy_id, owner_id) REFERENCES customer_policies (id, owner_id),
FOREIGN KEY(policy_id) REFERENCES customer_policies (id),
FOREIGN KEY(owner_id) REFERENCES users (id),
FOREIGN KEY(assigned_reviewer) REFERENCES users (id),
FOREIGN KEY(terms_id) REFERENCES policy_terms (id)
)""",
        """CREATE INDEX ix_customer_policy_reviews_policy_id
ON customer_policy_reviews (policy_id)""",
    ),
    (
        """CREATE TABLE customer_policy_review_events (
id UUID NOT NULL,
review_id UUID NOT NULL,
actor_id UUID NOT NULL,
request_key UUID NOT NULL,
action VARCHAR(20) NOT NULL,
request_digest VARCHAR(64) NOT NULL,
reason_digest VARCHAR(64) NOT NULL,
created_at TIMESTAMP WITH TIME ZONE NOT NULL,
PRIMARY KEY (id),
UNIQUE (actor_id, request_key),
FOREIGN KEY(review_id) REFERENCES customer_policy_reviews (id),
FOREIGN KEY(actor_id) REFERENCES users (id)
)""",
    ),
    (
        """CREATE TABLE customer_policy_question_requests (
id UUID NOT NULL,
owner_id UUID NOT NULL,
request_key UUID NOT NULL,
turn_id UUID NOT NULL,
request_digest VARCHAR(64) NOT NULL,
created_at TIMESTAMP WITH TIME ZONE NOT NULL,
PRIMARY KEY (id),
UNIQUE (owner_id, request_key),
FOREIGN KEY(owner_id) REFERENCES users (id),
FOREIGN KEY(turn_id) REFERENCES customer_policy_turns (id)
)""",
        """CREATE INDEX ix_customer_policy_question_requests_created_at ON
customer_policy_question_requests (created_at)""",
    ),
)

PRIVATE_CHECK = (
    "(record_kind = 'legacy' AND policy_document_id IS NOT NULL AND effective_date IS NOT "
    "NULL AND publication_digest IS NULL AND reviewed_facts_json IS NULL AND "
    "customer_policy_id IS NULL) OR (record_kind = 'reviewed_v1' AND policy_document_id IS "
    "NULL AND effective_date IS NULL AND expiry_date IS NULL AND publication_digest IS NOT "
    "NULL AND version_hash = publication_digest AND reviewed_facts_json IS NOT NULL AND "
    "sum_insured_min IS NULL AND sum_insured_max IS NULL AND entry_age_min IS NULL AND "
    "entry_age_max IS NULL AND waiting_period_days_preexisting IS NULL AND exclusions_json "
    "IS NULL AND premium_rate_table_json IS NULL AND customer_policy_id IS NULL) OR "
    "(record_kind = 'customer_reviewed_v1' AND customer_policy_id IS NOT NULL AND "
    "policy_document_id IS NULL AND publication_digest IS NULL AND effective_date IS NULL "
    "AND expiry_date IS NULL AND reviewed_facts_json IS NOT NULL AND sum_insured_min IS "
    "NULL AND sum_insured_max IS NULL AND entry_age_min IS NULL AND entry_age_max IS NULL "
    "AND waiting_period_days_preexisting IS NULL AND exclusions_json IS NULL AND "
    "premium_rate_table_json IS NULL) "
)


def upgrade() -> None:
    for sql in TABLE_SQL[0]:
        op.execute(sql)
    op.add_column("policy_terms", sa.Column("customer_policy_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_terms_customer_policy",
        "policy_terms",
        "customer_policies",
        ["customer_policy_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index("ix_policy_terms_customer_policy_id", "policy_terms", ["customer_policy_id"])
    op.drop_constraint("ck_policy_terms_record_kind", "policy_terms", type_="check")
    op.create_check_constraint("ck_policy_terms_record_kind", "policy_terms", PRIVATE_CHECK)
    for group in TABLE_SQL[1:]:
        for sql in group:
            op.execute(sql)
    op.execute("""
        CREATE FUNCTION private_policy_event_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          RAISE EXCEPTION 'Private review decisions are immutable' USING ERRCODE='23514';
        END $$
    """)
    op.execute("""
        CREATE TRIGGER private_policy_event_immutable BEFORE UPDATE OR DELETE
        ON customer_policy_review_events FOR EACH ROW
        EXECUTE FUNCTION private_policy_event_immutable()
    """)
    op.execute("""
        CREATE FUNCTION private_policy_terms_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF TG_OP = 'DELETE' THEN
            IF OLD.record_kind = 'customer_reviewed_v1' THEN
              RAISE EXCEPTION 'Private reviewed terms are immutable' USING ERRCODE='23514';
            END IF;
            RETURN OLD;
          END IF;
          IF OLD.record_kind = 'customer_reviewed_v1'
             OR NEW.record_kind = 'customer_reviewed_v1' THEN
            IF NEW.record_kind = OLD.record_kind
               AND NEW.reviewed_facts_json = '{}'::jsonb
               AND (to_jsonb(NEW) - 'reviewed_facts_json')
                   = (to_jsonb(OLD) - 'reviewed_facts_json')
               AND EXISTS(SELECT 1 FROM customer_policies
                          WHERE id = OLD.customer_policy_id AND archived) THEN
              RETURN NEW;
            END IF;
            RAISE EXCEPTION 'Private reviewed terms are immutable' USING ERRCODE='23514';
          END IF;
          RETURN NEW;
        END $$
    """)
    op.execute("""
        CREATE TRIGGER private_policy_terms_immutable BEFORE UPDATE OR DELETE
        ON policy_terms FOR EACH ROW EXECUTE FUNCTION private_policy_terms_immutable()
    """)


def downgrade() -> None:
    connection = op.get_bind()
    if connection.scalar(sa.text("SELECT EXISTS(SELECT 1 FROM customer_policies)")):
        raise RuntimeError("Private policy history must not be discarded by a downgrade")
    op.execute("DROP TRIGGER private_policy_terms_immutable ON policy_terms")
    op.execute("DROP FUNCTION private_policy_terms_immutable()")
    for table in (
        "customer_policy_question_requests",
        "customer_policy_review_events",
        "customer_policy_reviews",
        "customer_policy_turns",
        "customer_policy_members",
        "customer_policy_documents",
    ):
        op.drop_table(table)
    op.execute("DROP FUNCTION private_policy_event_immutable()")
    op.drop_constraint("ck_policy_terms_record_kind", "policy_terms", type_="check")
    op.create_check_constraint("ck_policy_terms_record_kind", "policy_terms", LEGACY_CHECK)
    op.drop_index("ix_policy_terms_customer_policy_id", table_name="policy_terms")
    op.drop_constraint("fk_terms_customer_policy", "policy_terms", type_="foreignkey")
    op.drop_column("policy_terms", "customer_policy_id")
    op.drop_table("customer_policies")
