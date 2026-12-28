"""Learning preferences require owned members and current independently reviewed evidence."""
import io
import logging
import uuid
from datetime import timedelta
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import func, select

from alembic import command
from app.core.consent import LIFE_POLICY_CONSENT_VERSION
from app.models.db.consent_record import ConsentRecord
from app.models.db.customer_policy import CustomerPolicy, CustomerPolicyReview, CustomerPolicyTurn
from app.models.db.policy_learning import PolicyLearningEvent
from app.policy_assistant.contracts import LIFE_DOCUMENT_CONSENT_VERSION
from app.policy_assistant.store import now
from tests.unit.test_customer_policy_remaining import ask, setup_policy
from tests.unit.test_customer_policy_uploads import create_policy
from tests.unit.test_customer_policy_uploads import private_client as private_client
from tests.unit.test_customer_policy_waiting import member


async def checklist(client, policy, selected):
    response = await client.get(
        f"/v1/customer-policies/{policy}/learning", params={"member_id": selected}
    )
    assert response.status_code == 200, response.text
    return response.json()


def change(view, selected, **updates):
    return {"request_key": str(uuid.uuid4()), "revision": view["revision"],
            "member_id": selected, "topic": "waiting_period", "action": "revisit", **updates}


@pytest.mark.asyncio
async def test_preferences_resume_and_revision_invalidates_without_factual_claims(private_client):
    client, factory, _, _, _ = private_client
    policy = await create_policy(client)
    selected = await member(client, policy)
    initial = await checklist(client, policy, selected)
    assert len(initial["items"]) == 7
    assert {item["state"] for item in initial["items"]} == {"pending"}
    body = change(initial, selected)
    path = f"/v1/customer-policies/{policy}/learning"
    first = await client.post(path, json=body)
    assert first.status_code == 200, first.text
    assert first.json()["items"][0]["state"] == "revisit"
    assert (await client.post(path, json=body)).status_code == 200
    assert (await client.post(path, json={**body, "action": "unsure"})).status_code == 409
    assert (await checklist(client, policy, selected))["items"][0]["state"] == "revisit"
    async with factory() as db, db.begin():
        stored = await db.get(CustomerPolicy, uuid.UUID(policy))
        assert stored is not None
        stored.revision += 1
    assert {item["state"] for item in (await checklist(client, policy, selected))["items"]} == {
        "pending"
    }
    assert (await client.post(path, json=body)).status_code == 409
    assert (await client.delete(f"/v1/customer-policies/{policy}")).status_code == 200
    async with factory() as db:
        assert await db.scalar(select(func.count()).select_from(PolicyLearningEvent).where(
            PolicyLearningEvent.policy_id == uuid.UUID(policy)
        )) == 0


@pytest.mark.asyncio
async def test_foreign_member_owner_invalid_action_and_missing_answer_are_rejected(private_client):
    client, _, identity, owners, _ = private_client
    policy = await create_policy(client)
    selected = await member(client, policy)
    foreign = await create_policy(client)
    foreign_member = await member(client, foreign)
    view = await checklist(client, policy, selected)
    path = f"/v1/customer-policies/{policy}/learning"
    for updates, status in [({"member_id": foreign_member}, 404),
                            ({"action": "understood"}, 409), ({"action": "invented"}, 422)]:
        response = await client.post(path, json=change(view, selected, **updates))
        assert response.status_code == status, response.text
    assert (await client.get(path, params={"member_id": foreign_member})).status_code == 404
    identity["owner"] = owners[1]
    assert (await client.get(path, params={"member_id": selected})).status_code == 404
    assert (await client.post(path, json=change(view, selected))).status_code == 404


@pytest.mark.asyncio
async def test_understood_rechecks_independent_review_and_expiry(private_client):
    client, factory, _, _, _ = private_client
    policy, selected, other, _, held, _, _ = await setup_policy(client)
    path = f"/v1/customer-policies/{policy}/learning"
    view = await checklist(client, policy, selected)
    # setup_policy supplies reviewed fixtures, while its original held turn remains reproducible.
    answered = await ask(
        client, policy, selected, "Explain waiting periods", coverage_start="2020-01-01"
    )
    assert answered["status"] == "answered", answered
    body = change(view, selected, action="understood", turn_id=answered["turn_id"])
    result = await client.post(path, json=body)
    assert result.status_code == 200, result.text
    assert result.json()["items"][0]["state"] == "understood"
    assert (await client.post(path, json=change(view, other, action="understood",
                                             turn_id=answered["turn_id"]))).status_code == 409
    async with factory() as db, db.begin():
        review = await db.scalar(select(CustomerPolicyReview).where(
            CustomerPolicyReview.policy_id == uuid.UUID(policy)
        ))
        assert review is not None
        review.expires_at = now() - timedelta(seconds=1)
    assert (await checklist(client, policy, selected))["items"][0]["state"] == "pending"
    assert (await client.post(path, json=change(view, selected, action="understood",
                                             turn_id=answered["turn_id"]))).status_code == 409


def test_learning_migration_renders_upgrade_and_downgrade_without_database(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql+asyncpg://offline@127.0.0.1/offline")
    output = io.StringIO()
    logger = logging.getLogger("app.rag.ingestion_screening")
    logger.disabled = False
    backend_root = Path(__file__).resolve().parents[2]
    config = Config(str(backend_root / "alembic.ini"), output_buffer=output)
    config.set_main_option("script_location", str(backend_root / "alembic"))
    command.upgrade(config, "018_customer_policies:019_policy_learning", sql=True)
    sql = output.getvalue()
    assert "CREATE TABLE policy_learning_events" in sql
    assert "UNIQUE (owner_id, request_key)" in sql
    assert "ix_learning_scope" in sql
    output.seek(0)
    output.truncate()
    command.downgrade(config, "019_policy_learning:018_customer_policies", sql=True)
    assert "DROP TABLE policy_learning_events" in output.getvalue()
    assert not logger.disabled


@pytest.mark.asyncio
async def test_missing_evidence_and_simulated_answers_never_count_as_understood(private_client):
    client, factory, _, _, _ = private_client
    policy = await create_policy(client)
    selected = await member(client, policy)
    path = f"/v1/customer-policies/{policy}/learning"
    view = await checklist(client, policy, selected)
    missing = await ask(client, policy, selected, "Explain waiting periods")
    assert missing["status"] != "answered"
    body = change(view, selected, action="understood", turn_id=missing["turn_id"])
    assert (await client.post(path, json=body)).status_code == 409
    approved_policy, selected, _, _, _, _, _ = await setup_policy(client)
    path = f"/v1/customer-policies/{approved_policy}/learning"
    view = await checklist(client, approved_policy, selected)
    answered = await ask(
        client, approved_policy, selected, "Explain waiting periods", coverage_start="2020-01-01"
    )
    assert answered["status"] == "answered"
    async with factory() as db, db.begin():
        turn = await db.get(CustomerPolicyTurn, uuid.UUID(answered["turn_id"]))
        assert turn is not None
        turn.response = {**turn.response, "simulated": True}
    assert (await client.post(path, json=change(
        view, selected, action="understood", turn_id=answered["turn_id"]
    ))).status_code == 409
    assert {item["state"] for item in (await checklist(
        client, approved_policy, selected
    ))["items"]} == {"pending"}


@pytest.mark.asyncio
@pytest.mark.parametrize("action", ["pending", "explain_again", "unsure", "revisit"])
async def test_all_nonfactual_preferences_are_durable_without_review(private_client, action):
    client, _, _, _, _ = private_client
    policy = await create_policy(client)
    selected = await member(client, policy)
    view = await checklist(client, policy, selected)
    path = f"/v1/customer-policies/{policy}/learning"
    result = await client.post(path, json=change(view, selected, action=action))
    assert result.status_code == 200, result.text
    assert (await checklist(client, policy, selected))["items"][0]["state"] == action


@pytest.mark.asyncio
async def test_health_learning_never_presents_health_topics_for_a_life_policy(private_client):
    client, factory, _, _, _ = private_client
    policy = await create_policy(client)
    selected = await member(client, policy)
    view = await checklist(client, policy, selected)
    async with factory() as db, db.begin():
        stored = await db.get(CustomerPolicy, uuid.UUID(policy))
        assert stored is not None
        stored.product_kind = "life"
        stored.product_uin = "SYNTHETIC-UIN"
        stored.wording_version = "SYNTHETIC-VERSION"
        stored.selected_option = "SYNTHETIC-OPTION"
        stored.consent_version = LIFE_DOCUMENT_CONSENT_VERSION
    path = f"/v1/customer-policies/{policy}/learning"
    assert (await client.get(path, params={"member_id": selected})).status_code == 403
    async with factory() as db, db.begin():
        stored = await db.get(CustomerPolicy, uuid.UUID(policy))
        assert stored is not None
        db.add(ConsentRecord(id=uuid.uuid4(), user_id=stored.owner_id, scope="process_life_policy",
                             purpose_version=LIFE_POLICY_CONSENT_VERSION, granted_at=now()))
    assert (await client.get(path, params={"member_id": selected})).status_code == 409
    assert (await client.post(path, json=change(view, selected))).status_code == 409
