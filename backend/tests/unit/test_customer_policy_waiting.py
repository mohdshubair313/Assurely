import base64
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from tests.unit.test_customer_policy_uploads import create_policy, pdf_bytes
from tests.unit.test_customer_policy_uploads import private_client as private_client


async def upload(client, policy, text, kind="wording"):
    result = await client.post(
        f"/v1/customer-policies/{policy}/documents",
        json={
            "request_key": str(uuid.uuid4()),
            "kind": kind,
            "filename": f"synthetic-{kind}.pdf",
            "content_base64": base64.b64encode(pdf_bytes("SYNTHETIC FIXTURE\n" + text)).decode(),
        },
    )
    assert result.status_code == 201, result.text
    document = result.json()["id"]
    response = await client.post(f"/v1/customer-policies/{policy}/documents/{document}/process")
    assert response.json()["state"] == "ready", response.text
    return document


async def member(client, policy):
    result = await client.post(
        f"/v1/customer-policies/{policy}/members",
        json={
            "request_key": str(uuid.uuid4()),
            "name": "Synthetic member",
        },
    )
    assert result.status_code == 201, result.text
    return result.json()["id"]


async def approve(client, reference, rules=None):
    result = await client.post(f"/v1/customer-policy-reviews/{reference}/claim", json={})
    assert result.status_code == 200, result.text
    details = result.json()
    decision = {
        "request_key": str(uuid.uuid4()),
        "revision": details["revision"],
        "action": "approve",
        "reason": "Independently checked synthetic fixture pages",
        "rules": {**(rules or details["proposed_rules"]), "document_match_confirmed": True},
        "expires_at": (datetime.now(UTC) + timedelta(days=1)).isoformat(),
    }
    response = await client.post(f"/v1/customer-policy-reviews/{reference}/decision", json=decision)
    assert response.status_code == 200, response.text
    assert (
        await client.post(f"/v1/customer-policy-reviews/{reference}/decision", json=decision)
    ).json() == response.json()
    return details, decision


@pytest.mark.asyncio
async def test_upload_missing_date_followup_reviewed_cited_answer(private_client):
    client, _, _, _, _ = private_client
    policy = await create_policy(client)
    wording = await upload(client, policy, "PED waiting period: 24 calendar months.")
    await upload(client, policy, "Personal schedule for Synthetic member.", "schedule")
    selected_member = await member(client, policy)
    request = {
        "request_key": str(uuid.uuid4()),
        "member_id": selected_member,
        "question": "When does my waiting period end?",
    }
    first = await client.post(f"/v1/customer-policies/{policy}/questions", json=request)
    assert first.status_code == 200, first.text
    data = first.json()
    assert data["status"] == "needs_input"
    assert data["missing_inputs"][0]["key"] == "coverage_start"
    assert data["claims"] == []
    await approve(client, data["review_reference"])
    request.update(
        request_key=str(uuid.uuid4()),
        turn_id=data["turn_id"],
        inputs={"coverage_start": "2025-01-31", "as_of": "2026-12-02"},
    )
    result = await client.post(f"/v1/customer-policies/{policy}/questions", json=request)
    assert result.status_code == 200, result.text
    answer = result.json()
    assert answer["turn_id"] == data["turn_id"]
    assert answer["status"] == "answered", answer
    assert answer["calculations"][0]["result"] == "2027-01-31"
    assert answer["claims"][0]["sources"][0]["document_id"] == wording
    assert answer["claims"][0]["sources"][0]["url"].endswith(f"/{wording}/file#page=1")
    assert answer["delivery_hold"] is False
    replay = (await client.post(f"/v1/customer-policies/{policy}/questions", json=request)).json()
    assert {key: value for key, value in replay.items() if key != "display_until"} == {
        key: value for key, value in answer.items() if key != "display_until"
    }


@pytest.mark.asyncio
async def test_unapproved_answers_are_held_and_review_requests_deduplicate(private_client):
    client, _, _, _, _ = private_client
    policy = await create_policy(client)
    await upload(client, policy, "PED waiting period: 24 calendar months.")
    await upload(client, policy, "Synthetic schedule with member coverage details.", "schedule")
    selected_member = await member(client, policy)
    body = {
        "request_key": str(uuid.uuid4()),
        "member_id": selected_member,
        "question": "When does the waiting period end?",
        "inputs": {"coverage_start": "2025-01-01"},
    }
    first = (await client.post(f"/v1/customer-policies/{policy}/questions", json=body)).json()
    body["request_key"] = str(uuid.uuid4())
    second = (
        await client.post(f"/v1/customer-policies/{policy}/voice-simulation", json=body)
    ).json()
    assert first["status"] == second["status"] == "review_required"
    assert first["review_reference"] == second["review_reference"]
    assert second["simulated"] is True
    assert second["delivery_hold"] is True
    assert second["claims"] == second["calculations"] == []


@pytest.mark.asyncio
async def test_policy_switch_and_foreign_member_or_turn_are_rejected(private_client):
    client, _, identity, owners, _ = private_client
    policy = await create_policy(client)
    await upload(client, policy, "PED waiting period: 24 calendar months.")
    await upload(client, policy, "Synthetic member schedule.", "schedule")
    selected_member = await member(client, policy)
    body = {
        "request_key": str(uuid.uuid4()),
        "member_id": selected_member,
        "question": "Waiting period?",
    }
    first = (await client.post(f"/v1/customer-policies/{policy}/questions", json=body)).json()
    second_policy = await create_policy(client, "Second synthetic policy")
    body["request_key"] = str(uuid.uuid4())
    assert (
        await client.post(f"/v1/customer-policies/{second_policy}/questions", json=body)
    ).status_code == 404
    identity["owner"] = owners[1]
    assert (
        await client.get(f"/v1/customer-policies/{policy}/questions/{first['turn_id']}")
    ).status_code == 404
