import uuid

import pytest

from tests.unit.test_customer_policy_uploads import create_policy
from tests.unit.test_customer_policy_uploads import private_client as private_client
from tests.unit.test_customer_policy_waiting import approve, member, upload


async def setup_policy(client, *, employer=False, wait=24, cis_wait=None):
    if employer:
        response = await client.post(
            "/v1/customer-policies",
            json={
                "request_key": str(uuid.uuid4()),
                "name": "Synthetic employer cover",
                "employer": True,
                "document_consent_version": "private-documents-2026-12-02",
            },
        )
        policy = response.json()["id"]
    else:
        policy = await create_policy(client)
    text = (f"PED waiting period: {wait} calendar months.\n"
            "Disclose known medical conditions and ongoing treatment.\n"
            "Maternity waiting period is 12 calendar months.\n"
            "Diabetes exclusion applies only when specifically endorsed for the named member.")
    schedule_text = (f"Synthetic member schedule. PED waiting period: {wait} calendar months. "
                     "Sum insured: INR 500000. Policy year 2026.")
    wording = await upload(client, policy, text)
    schedule = await upload(client, policy, schedule_text, "schedule")
    cis = (
        await upload(client, policy, f"PED waiting period: {cis_wait} calendar months.", "cis")
        if cis_wait
        else None
    )
    selected = await member(client, policy)
    other_member = await member(client, policy)
    body = {
        "request_key": str(uuid.uuid4()),
        "member_id": selected,
        "question": "Check policy exclusions",
        "inputs": {"as_of": "2026-12-02"},
    }
    held = (await client.post(f"/v1/customer-policies/{policy}/questions", json=body)).json()
    def ref(document, quote):
        return {"document_id": document, "pdf_page": 1,
                "clause": "Synthetic clause", "quote": quote}
    refs = [
        ref(wording, f"PED waiting period: {wait} calendar months."),
        ref(schedule, schedule_text),
    ]
    facts = [
        {"name": "base_ped_wait", "value": f"{wait} calendar_months", "reference": item}
        for item in refs
    ]
    if cis:
        facts.append(
            {
                "name": "base_ped_wait",
                "value": f"{cis_wait} calendar_months",
                "reference": ref(cis, f"PED waiting period: {cis_wait} calendar months."),
            }
        )
    rules = {
        "waits": [
            {
                "benefit": "PED",
                "period": {"kind": "waiting_period", "count": wait, "unit": "calendar_months"},
                "references": [refs[0]],
            },
            {
                "benefit": "maternity",
                "period": {"kind": "waiting_period", "count": 12, "unit": "calendar_months"},
                "references": [ref(wording, "Maternity waiting period is 12 calendar months.")],
            },
        ],
        "cover": {
            "aggregate_deductible_paise": 0,
            "aggregate_basis": "shared",
            "sum_insured_paise": 50000000,
            "basis": "family_floater",
            "policy_year_start": "2026-01-01",
            "policy_year_end": "2026-12-31",
            "member_ids": [selected, other_member],
            "references": [refs[1]],
        },
        "document_facts": facts,
        "disclosure_guidance": {
            "requirements": "Disclose known conditions and ongoing treatment",
            "references": [
                ref(wording, "Disclose known medical conditions and ongoing treatment.")
            ],
        },
        "exclusions": [
            {
                "condition": "diabetes",
                "member_id": other_member,
                "effect": "excluded",
                "explanation": "Only the specifically named member has this reviewed endorsement.",
                "references": [
                    ref(
                        wording,
                        "Diabetes exclusion applies only when specifically endorsed "
                        "for the named member.",
                    )
                ],
            }
        ],
    }
    await approve(client, held["review_reference"], rules)
    return policy, selected, other_member, body, held, rules, refs


async def ask(client, policy, member_id, question, **inputs):
    response = await client.post(
        f"/v1/customer-policies/{policy}/questions",
        json={
            "request_key": str(uuid.uuid4()),
            "member_id": member_id,
            "question": question,
            "inputs": inputs,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.asyncio
async def test_member_disclosures_and_exclusion_mention_is_not_applicability(private_client):
    client = private_client[0]
    policy, selected, other, *_ = await setup_policy(client)
    missing = await ask(client, policy, selected, "Check medical disclosures")
    assert missing["missing_inputs"][0]["kind"] == "disclosures"
    details = [
        {
            "condition": "diabetes",
            "diagnosed_on": "2020-01-01",
            "treatment": "Declared medication",
            "disclosed_in_proposal": None,
        }
    ]
    declared = await ask(
        client,
        policy,
        selected,
        "Check medical disclosures",
        disclosures=details,
        disclosures_complete=True,
    )
    assert declared["status"] == "answered" and "unknown" in declared["explanation"]
    mention = await ask(
        client,
        policy,
        selected,
        "Is this condition excluded?",
        condition="diabetes",
        disclosures=details,
        disclosures_complete=True,
    )
    assert mention["status"] == "review_required" and mention["delivery_hold"] is True
    assert "mention alone" in mention["explanation"] and mention["supporting_clauses"]
    applicable = await ask(
        client,
        policy,
        other,
        "Is this condition excluded?",
        condition="diabetes",
        disclosures=details,
        disclosures_complete=True,
    )
    assert applicable["status"] == "answered" and "'excluded'" in applicable["explanation"]


@pytest.mark.asyncio
async def test_benefit_specific_wait_and_policy_start_anchor(private_client):
    client = private_client[0]
    policy, selected, _, _, held, rules, _ = await setup_policy(client)
    answer = await ask(
        client,
        policy,
        selected,
        "When does the maternity waiting period end?",
        coverage_start="2025-01-31",
        as_of="2026-12-02",
    )
    assert answer["status"] == "answered"
    assert answer["calculations"][0]["result"] == "2026-01-31"
    rules["waits"][1]["anchor"] = "policy_start"
    await approve(client, held["review_reference"], rules)
    missing = await ask(
        client, policy, selected, "Maternity waiting period?", coverage_start="2025-01-31"
    )
    assert missing["missing_inputs"][0]["key"] == "policy_start"
    answer = await ask(
        client, policy, selected, "Maternity waiting period?", policy_start="2025-02-28"
    )
    assert answer["calculations"][0]["result"] == "2026-02-28"


@pytest.mark.asyncio
async def test_cis_conflict_is_cited_held_and_reviewer_resolution_resumes_same_turn(private_client):
    client = private_client[0]
    policy, selected, _, _, held, rules, refs = await setup_policy(client, cis_wait=36)
    conflict = await ask(client, policy, selected, "Cross-check my CIS")
    assert conflict["status"] == "review_required" and conflict["claims"] == []
    assert len({source["document_id"] for source in conflict["supporting_clauses"]}) == 3
    assert all(source["last_verified"] for source in conflict["supporting_clauses"])
    rules["fact_resolutions"] = [
        {
            "name": "base_ped_wait",
            "value": "24 calendar_months",
            "reason": "The applicable synthetic personal schedule confirms 24; "
                      "the supplied CIS version differs.",
            "references": [*refs, rules["document_facts"][-1]["reference"]],
        }
    ]
    await approve(client, held["review_reference"], rules)
    response = await client.get(f"/v1/customer-policies/{policy}/questions/{conflict['turn_id']}")
    assert response.json()["status"] == "answered", response.text
    assert response.json()["turn_id"] == conflict["turn_id"]
    assert "resolution" in response.json()["explanation"]


@pytest.mark.asyncio
async def test_cis_missing_and_employer_comparison_cites_both_owned_policies(private_client):
    client, _, identity, owners, _ = private_client
    first, selected, *_ = await setup_policy(client, wait=24)
    missing = await ask(client, first, selected, "Cross-check my CIS")
    assert (
        missing["status"] == "needs_input"
        and "Customer Information Sheet" in missing["explanation"]
    )
    second, second_member, *_ = await setup_policy(client, employer=True, wait=36)
    missing = await ask(
        client, first, selected, "Compare employer coverage", comparison_policy_id=second
    )
    assert missing["missing_inputs"][0]["key"] == "comparison_member_id"
    answer = await ask(
        client,
        first,
        selected,
        "Compare employer coverage",
        comparison_policy_id=second,
        comparison_member_id=second_member,
    )
    assert answer["status"] == "answered", answer
    assert {source["policy_id"] for source in answer["claims"][0]["sources"]} == {first, second}
    assert (
        "24 calendar_months" in answer["explanation"]
        and "36 calendar_months" in answer["explanation"]
    )
    identity["owner"] = owners[1]
    foreign_policy = await create_policy(client, "Other account")
    foreign_member = await member(client, foreign_policy)
    identity["owner"] = owners[0]
    rejected = await client.post(
        f"/v1/customer-policies/{first}/questions",
        json={
            "request_key": str(uuid.uuid4()),
            "member_id": selected,
            "question": "Compare employer coverage",
            "inputs": {
                "comparison_policy_id": foreign_policy,
                "comparison_member_id": foreign_member,
            },
        },
    )
    assert rejected.status_code == 404


@pytest.mark.asyncio
async def test_cashless_source_unavailable_never_claims_verification(private_client):
    client = private_client[0]
    policy, selected, *_ = await setup_policy(client)
    answer = await ask(
        client, policy, selected, "Is this hospital cashless?", hospital="Synthetic hospital"
    )
    assert answer["status"] == "unavailable" and "Unverified" in answer["explanation"]
    assert answer["claims"] == [] and answer["delivery_hold"] is True
