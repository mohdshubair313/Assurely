"""Replay learning isolation/approval scenarios against explicitly disposable PostgreSQL."""
import pytest

from tests.integration.test_customer_policy_postgres import (
    URL,
)
from tests.integration.test_customer_policy_postgres import (
    postgres_database as postgres_database,
)
from tests.integration.test_customer_policy_postgres import private_client as private_client
from tests.unit.test_customer_policy_learning import (  # noqa: F401
    test_all_nonfactual_preferences_are_durable_without_review,
    test_foreign_member_owner_invalid_action_and_missing_answer_are_rejected,
    test_health_learning_never_presents_health_topics_for_a_life_policy,
    test_missing_evidence_and_simulated_answers_never_count_as_understood,
    test_preferences_resume_and_revision_invalidates_without_factual_claims,
    test_understood_rechecks_independent_review_and_expiry,
)

pytestmark = pytest.mark.skipif(
    not URL, reason="Explicit disposable private-policy database required"
)
