import io
import logging

from alembic.config import Config
from sqlalchemy import select
from sqlalchemy.dialects import postgresql

from alembic import command
from app.models.db.policy_terms import PolicyTerms


def test_legacy_terms_select_does_not_require_the_unapplied_private_column():
    legacy = str(select(PolicyTerms).compile(dialect=postgresql.dialect()))
    assert "customer_policy_id" not in legacy
    private = str(select(PolicyTerms).where(PolicyTerms.customer_policy_id.is_not(None)))
    assert "customer_policy_id IS NOT NULL" in private

def test_additive_private_policy_migration_renders_postgresql_sql_without_connecting(monkeypatch):
    application_logger = logging.getLogger("app.rag.ingestion_screening")
    monkeypatch.setattr(application_logger, "disabled", False)
    output = io.StringIO()
    config = Config("alembic.ini", output_buffer=output)
    command.upgrade(config, "017_voice_byol_turns:018_customer_policies", sql=True)
    assert not application_logger.disabled, "Migration setup must preserve application diagnostics"
    sql = output.getvalue()
    assert "CREATE TABLE customer_policies" in sql
    assert "CREATE TABLE customer_policy_question_requests" in sql
    assert "ADD COLUMN customer_policy_id UUID" in sql
    assert "customer_reviewed_v1" in sql
    assert "private_policy_event_immutable" in sql
    assert "private_policy_terms_immutable" in sql
    assert "CREATE TABLE voice_" not in sql
