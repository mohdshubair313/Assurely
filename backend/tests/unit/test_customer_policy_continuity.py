import uuid

import pytest

from tests.unit.test_customer_policy_uploads import create_policy
from tests.unit.test_customer_policy_uploads import private_client as private_client
from tests.unit.test_customer_policy_waiting import approve, member, upload


@pytest.mark.asyncio
async def test_documented_start_and_credit_resume_original_question(private_client):
    client = private_client[0]
    policy = await create_policy(client)
    wording = await upload(client, policy, "PED waiting period: 24 calendar months.")
    schedule_text = "Member initial coverage start: 2025-01-31. PED continuity credit: 30 days."
    schedule = await upload(client, policy, schedule_text, "schedule")
    selected = await member(client, policy)
    question = {"request_key": str(uuid.uuid4()), "member_id": selected,
                "question": "Waiting period end?"}
    held = (await client.post(f"/v1/customer-policies/{policy}/questions", json=question)).json()
    wait_ref = {"document_id": wording, "pdf_page": 1, "clause": "Synthetic PED wait",
                "quote": "PED waiting period: 24 calendar months."}
    date_ref = {"document_id": schedule, "pdf_page": 1,
                "clause": "Synthetic member dates", "quote": schedule_text}
    rules = {
        "waits": [{"period": {"kind": "waiting_period", "count": 24, "unit": "calendar_months"},
                   "references": [wait_ref]}],
        "coverage_dates": [{"member_id": selected, "anchor": "member_coverage_start",
                            "date": "2025-01-31", "references": [date_ref]}],
        "continuity_credits": [{"member_id": selected, "benefit": "PED", "days": 30,
                               "references": [date_ref]}],
    }
    await approve(client, held["review_reference"], rules)
    path = f"/v1/customer-policies/{policy}/questions/{held['turn_id']}"
    answer = (await client.get(path)).json()
    assert answer["status"] == "answered"
    assert answer["calculations"][0]["result"] == "2027-01-01"
    assert answer["calculations"][0]["inputs"]["start_source"] == "reviewed_document"
    question.update(request_key=str(uuid.uuid4()), turn_id=held["turn_id"],
                    inputs={"declared_credit_days": 60})
    response = await client.post(f"/v1/customer-policies/{policy}/questions", json=question)
    uncertain = response.json()
    assert uncertain["status"] == "review_required" and uncertain["calculations"] == []
