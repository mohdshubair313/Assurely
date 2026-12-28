"""Synthetic life evidence through genuine owner/reviewer API gates."""
import hashlib
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.core.consent import LIFE_POLICY_CONSENT_VERSION
from app.models.db.consent_record import ConsentRecord
from app.models.db.customer_policy import CustomerPolicyReview
from tests.unit.test_customer_policy_uploads import pdf_bytes
from tests.unit.test_customer_policy_uploads import private_client as private_client
from tests.unit.test_customer_policy_waiting import member, upload


@pytest.mark.asyncio
async def test_life_reviewed_answer_exact_sources_and_expiry(private_client):
    client, factory, _, owners, _ = private_client
    async with factory() as db, db.begin():
        db.add(ConsentRecord(id=uuid.uuid4(), user_id=owners[0], scope="process_life_policy",
                            purpose_version=LIFE_POLICY_CONSENT_VERSION,
                            granted_at=datetime.now(UTC)))
    result = await client.post("/v1/customer-policies", json={
        "request_key": str(uuid.uuid4()), "name": "Synthetic life policy",
        "product_kind": "life", "product_uin": "SYNTHETIC-UIN",
        "wording_version": "fixture-v1", "selected_option": "synthetic-option",
        "document_consent_version": "private-life-documents-2026-12-25",
    })
    assert result.status_code == 201, result.text
    policy = result.json()["id"]
    text = "The selected death benefit is stated in the personal schedule."
    wording = await upload(client, policy, text)
    schedule = await upload(client, policy, text, "schedule")
    selected = await member(client, policy)
    body = {"request_key": str(uuid.uuid4()), "member_id": selected,
            "question": "Explain my benefits", "life_inputs": {
                "topic": "benefits", "member_id": selected, "as_of": "2026-12-25"}}
    path = f"/v1/customer-policies/{policy}/questions"
    response = await client.post(path, json=body)
    assert response.status_code == 200, response.text
    held = response.json()
    assert held["delivery_hold"] is True
    review = await client.post(
        f"/v1/customer-policy-reviews/{held['review_reference']}/claim", json={})
    assert review.status_code == 200, review.text
    details = review.json()
    checksum = hashlib.sha256(pdf_bytes("SYNTHETIC FIXTURE\n" + text)).hexdigest()
    ref = {"document_id": wording, "pdf_page": 1, "clause": "Synthetic clause", "quote": text}
    rules = {"product_uin": "SYNTHETIC-UIN", "wording_version": "fixture-v1",
             "selected_option": "synthetic-option", "revision": details["revision"],
             "documents": [{"document_id": wording, "kind": "wording", "sha256": checksum},
                           {"document_id": schedule, "kind": "schedule", "sha256": checksum}],
             "rules": [{"topic": "benefits", "explanation": text, "references": [ref]}]}
    decision = await client.post(f"/v1/customer-policy-reviews/{details['id']}/decision", json={
        "request_key": str(uuid.uuid4()), "revision": details["revision"],
        "action": "approve", "reason": "Independent synthetic source review",
        "life_rules": rules, "expires_at": (datetime.now(UTC) + timedelta(days=1)).isoformat(),
    })
    assert decision.status_code == 200, decision.text
    answer = await client.get(f"{path}/{held['turn_id']}")
    assert answer.status_code == 200, answer.text
    data = answer.json()
    assert data["status"] == "answered", data
    assert data["claims"][0]["sources"][0]["pdf_page"] == 1
    assert data["claims"][0]["sources"][0]["last_verified"]
    replay = await client.post(path, json=body)
    assert replay.status_code == 200, replay.text
    assert replay.json()["turn_id"] == held["turn_id"]
    assert replay.json()["claims"] == data["claims"]
    conflict = await client.post(path, json={**body, "question": "A different question"})
    assert conflict.status_code == 409
    assert (await client.post(path, json={**body, "request_key": str(uuid.uuid4()),
                                        "inputs": {"coverage_start": "2020-01-01"}})
            ).status_code == 422
    async with factory() as db, db.begin():
        receipt = await db.get(CustomerPolicyReview, uuid.UUID(details["id"]))
        assert receipt is not None
        receipt.expires_at = datetime.now(UTC) - timedelta(seconds=1)
    expired = (await client.get(f"{path}/{held['turn_id']}")).json()
    assert expired["delivery_hold"] is True
    assert expired["claims"] == []
