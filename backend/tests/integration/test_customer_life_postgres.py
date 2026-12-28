"""Synthetic independent life review through genuine PostgreSQL transactions."""
import pytest

from tests.integration.test_customer_policy_postgres import URL
from tests.integration.test_customer_policy_postgres import (
    postgres_database as postgres_database,
)
from tests.integration.test_customer_policy_postgres import private_client as private_client
from tests.unit.test_customer_life_policy import (  # noqa: F401
    test_life_reviewed_answer_exact_sources_and_expiry,
)

pytestmark = pytest.mark.skipif(
    not URL, reason="Explicit disposable private-policy database required"
)
