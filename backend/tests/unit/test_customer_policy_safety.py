import base64
import io
import uuid
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace

import pytest
from pypdf import PdfReader, PdfWriter
from sqlalchemy import select, update

from app.models.db.consent_record import ConsentRecord
from app.models.db.customer_policy import CustomerDocument, CustomerMember, CustomerPolicyReview
from app.models.db.policy_terms import PolicyTerms
from app.policy_assistant.calculations import waiting
from app.policy_assistant.contracts import AnswerInputs, ReviewedRules
from tests.unit.test_customer_policy_uploads import create_policy, pdf_bytes
from tests.unit.test_customer_policy_uploads import private_client as private_client
from tests.unit.test_customer_policy_waiting import approve, member, upload


async def approved_question(client):
    policy = await create_policy(client)
    await upload(client, policy, "PED waiting period: 24 calendar months.")
    await upload(client, policy, "Synthetic personal schedule for covered member.", "schedule")
    selected = await member(client, policy)
    body = {
        "request_key": str(uuid.uuid4()),
        "member_id": selected,
        "question": "Waiting period?",
        "inputs": {"coverage_start": "2025-01-31"},
    }
    held = (await client.post(f"/v1/customer-policies/{policy}/questions", json=body)).json()
    await approve(client, held["review_reference"])
    path = f"/v1/customer-policies/{policy}/questions/{held['turn_id']}"
    assert (await client.get(path)).json()["status"] == "answered"
    return policy, path, held


@pytest.mark.asyncio
async def test_revoked_expired_and_removed_reviewer_hold_fresh_reads(private_client, monkeypatch):
    client, factory, *_ = private_client
    policy, path, held = await approved_question(client)
    result = await client.post(
        f"/v1/customer-policy-reviews/{held['review_reference']}/decision",
        json={
            "request_key": str(uuid.uuid4()),
            "revision": 4,
            "action": "revoke",
            "reason": "Synthetic revocation",
        },
    )
    assert result.status_code == 200, result.text
    assert (await client.get(path)).json()["claims"] == []
    await approve(client, held["review_reference"])
    async with factory() as db, db.begin():
        await db.execute(
            update(CustomerPolicyReview)
            .where(CustomerPolicyReview.policy_id == uuid.UUID(policy))
            .values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
        )
    expired = (await client.get(path)).json()
    assert expired["delivery_hold"] and expired["status"] == "review_required"
    await approve(client, held["review_reference"])
    monkeypatch.setenv("POLICY_REVIEWER_SUBJECTS", "[]")
    assert (await client.get(path)).json()["delivery_hold"] is True


@pytest.mark.asyncio
async def test_consent_revocation_blocks_access_but_allows_content_erasure(private_client):
    client, factory, _, owners, _ = private_client
    policy, path, _ = await approved_question(client)
    details = (await client.get(f"/v1/customer-policies/{policy}")).json()
    document = details["documents"][0]["id"]
    async with factory() as db, db.begin():
        await db.execute(
            update(ConsentRecord)
            .where(ConsentRecord.user_id == owners[0])
            .values(revoked_at=datetime.now(UTC))
        )
    for target in [
        path,
        f"/v1/customer-policies/{policy}",
        f"/v1/customer-policies/{policy}/documents/{document}/file",
    ]:
        assert (await client.get(target)).status_code == 403
    assert (await client.delete(f"/v1/customer-policies/{policy}")).status_code == 200
    async with factory() as db:
        documents = list(
            await db.scalars(
                select(CustomerDocument).where(CustomerDocument.policy_id == uuid.UUID(policy))
            )
        )
        assert all(
            item.content == b"" and item.pages == [] and item.filename == "deleted.pdf"
            for item in documents
        )
        selected = await db.scalar(
            select(CustomerMember).where(CustomerMember.policy_id == uuid.UUID(policy))
        )
        assert selected.details == {}
        terms = await db.scalar(
            select(PolicyTerms).where(PolicyTerms.customer_policy_id == uuid.UUID(policy))
        )
        assert terms.reviewed_facts_json == {}


@pytest.mark.asyncio
async def test_page_two_citation_and_processing_lease_are_bound_to_exact_pdf(private_client):
    client, factory, *_ = private_client
    policy = await create_policy(client)
    writer = PdfWriter()
    for text in [
        "Synthetic fixture introduction without a waiting-period clause.",
        "PED waiting period: 24 calendar months.",
    ]:
        writer.add_page(PdfReader(io.BytesIO(pdf_bytes(text))).pages[0])
    output = io.BytesIO()
    writer.write(output)
    document = (
        await client.post(
            f"/v1/customer-policies/{policy}/documents",
            json={
                "request_key": str(uuid.uuid4()),
                "kind": "wording",
                "filename": "synthetic-two-page.pdf",
                "content_base64": base64.b64encode(output.getvalue()).decode(),
            },
        )
    ).json()["id"]
    processing = f"/v1/customer-policies/{policy}/documents/{document}/process"
    async with factory() as db, db.begin():
        row = await db.get(CustomerDocument, uuid.UUID(document))
        row.state, row.attempts, row.processing_started_at = "processing", 1, datetime.now(UTC)
    assert (await client.post(processing)).json()["attempts"] == 1
    async with factory() as db, db.begin():
        row = await db.get(CustomerDocument, uuid.UUID(document))
        row.processing_started_at = datetime.now(UTC) - timedelta(minutes=2)
    assert (await client.post(processing)).json()["state"] == "ready"
    await upload(client, policy, "Synthetic personal schedule for this member.", "schedule")
    selected = await member(client, policy)
    held = (
        await client.post(
            f"/v1/customer-policies/{policy}/questions",
            json={
                "request_key": str(uuid.uuid4()),
                "member_id": selected,
                "question": "Waiting period?",
                "inputs": {"coverage_start": "2025-01-31"},
            },
        )
    ).json()
    await approve(client, held["review_reference"])
    answered = (
        await client.get(f"/v1/customer-policies/{policy}/questions/{held['turn_id']}")
    ).json()
    assert answered["claims"][0]["sources"][0]["url"].endswith(f"/{document}/file#page=2")
    async with factory() as db, db.begin():
        row = await db.get(CustomerDocument, uuid.UUID(document))
        row.content = pdf_bytes("Different synthetic content")
    assert (
        await client.get(f"/v1/customer-policies/{policy}/documents/{document}/file")
    ).status_code == 409
    assert (await client.get(f"/v1/customer-policies/{policy}/questions/{held['turn_id']}")).json()[
        "delivery_hold"
    ] is True


@pytest.mark.parametrize(
    "unit,count,credit,expected",
    [
        ("calendar_months", 1, 10, "2024-02-19"),
        ("days", 30, 10, "2024-02-20"),
        ("calendar_months", 1, 100, "2024-01-31"),
    ],
)
def test_waiting_preserves_calendar_units_and_documented_credit(unit, count, credit, expected):
    selected = uuid.uuid4()
    reference = {
        "document_id": str(uuid.uuid4()),
        "pdf_page": 1,
        "clause": "Synthetic",
        "quote": "Synthetic clause",
    }
    rules = ReviewedRules.model_validate(
        {
            "waits": [
                {
                    "period": {"kind": "waiting_period", "count": count, "unit": unit},
                    "references": [reference],
                }
            ],
            "continuity_credits": [
                {"member_id": selected, "days": credit, "references": [reference]}
            ],
        }
    )
    result = waiting(
        rules,
        SimpleNamespace(id=selected, details={}),
        AnswerInputs(coverage_start=date(2024, 1, 31)),
    )
    assert result.calculations[0]["result"] == expected


@pytest.mark.asyncio
async def test_private_review_requires_document_match_attestation_and_rejects_foreign_sources(
    private_client,
):
    client = private_client[0]
    policy = await create_policy(client)
    await upload(client, policy, "PED waiting period: 24 calendar months.")
    await upload(client, policy, "Synthetic personal schedule for covered member.", "schedule")
    selected = await member(client, policy)
    held = (
        await client.post(
            f"/v1/customer-policies/{policy}/questions",
            json={
                "request_key": str(uuid.uuid4()),
                "member_id": selected,
                "question": "Waiting period?",
            },
        )
    ).json()
    review = (
        await client.post(f"/v1/customer-policy-reviews/{held['review_reference']}/claim", json={})
    ).json()
    body = {
        "request_key": str(uuid.uuid4()),
        "revision": review["revision"],
        "action": "approve",
        "reason": "Synthetic source check",
        "rules": review["proposed_rules"],
        "expires_at": (datetime.now(UTC) + timedelta(days=1)).isoformat(),
    }
    route = f"/v1/customer-policy-reviews/{review['id']}/decision"
    assert (await client.post(route, json=body)).status_code == 422
    body["rules"]["document_match_confirmed"] = True
    body["rules"]["waits"][0]["references"][0]["document_id"] = str(uuid.uuid4())
    assert (await client.post(route, json=body)).status_code == 422
