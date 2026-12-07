"""Internal deployment remains authenticated and cannot approve or dispatch."""
import uuid
from unittest.mock import patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.security import _internal_access, server_roles
from app.graph.nodes.escalate import dispatch_notification
from app.main import create_app
from app.ops.preflight import configuration_checks

OWNER = "3dec3e93-fad0-46b1-8393-2421e91376a7"


def config(**values):
    return Settings(_env_file=None, deployment_mode="internal_testing",
                    admin_subjects=[OWNER], auth_provider="clerk", **values)


def test_internal_preflight_requires_real_admin_and_closed_operators():
    checks = configuration_checks(config())
    assert checks["explicit_operator_roles"]
    assert checks["advisor_destination_configured"]
    assert not configuration_checks(config(advisor_subjects=[OWNER]))["explicit_operator_roles"]
    checks = configuration_checks(config(human_review_requests_enabled=True))
    assert not checks["explicit_operator_roles"]
    public = config()
    public.deployment_mode = "public"
    assert not configuration_checks(public)["explicit_operator_roles"]


def test_only_verified_admin_can_enter_internal_api():
    with patch("app.core.security.get_settings", return_value=config()):
        assert _internal_access(uuid.UUID(OWNER)) == uuid.UUID(OWNER)
        with pytest.raises(HTTPException) as exc:
            _internal_access(uuid.uuid4())
        assert exc.value.status_code == 403


def test_internal_mode_never_grants_review_or_publication_even_if_misconfigured():
    with patch("app.core.security.get_settings", return_value=config(
        advisor_subjects=[OWNER], policy_reviewer_subjects=[OWNER],
        policy_publisher_subjects=[OWNER],
    )):
        assert server_roles(uuid.UUID(OWNER)) == frozenset({"customer", "admin"})


def test_internal_retrieval_does_not_seed_example_policy_claims():
    from app.rag.vector_store import PolicyVectorStore

    with patch("app.rag.vector_store.get_settings", return_value=config()), patch.object(
        PolicyVectorStore, "_init_chroma",
    ) as initialize:
        store = PolicyVectorStore()
        assert store._fallback_docs == [] and store._collection is None
        initialize.assert_not_called()


@pytest.mark.asyncio
async def test_internal_notification_cannot_make_an_external_request():
    with patch("app.graph.nodes.escalate.httpx.AsyncClient") as client:
        receipt = await dispatch_notification({"event_id": "synthetic"}, config(
            advisor_webhook_url="https://receiver.example", advisor_webhook_token="synthetic",
        ))
        assert receipt["status"] == "unconfigured" and receipt["attempts"] == 0
        client.assert_not_called()


@pytest.mark.parametrize("path", [
    "/v1/policy-reviews", "/v1/policy-publications", "/v1/customer-policy-reviews",
    "/v1/advisor-reviews", "/v1/sessions/synthetic/report-release",
    "/v1/sessions/synthetic/human-review",
    "/v1/admin/human-review-queue",
])
def test_internal_review_and_release_endpoints_are_closed(path):
    with patch("app.main.get_settings", return_value=config()):
        response = TestClient(create_app()).post(path, json={})
    assert response.status_code == 403
