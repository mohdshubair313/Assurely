import uuid
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.policy_assistant.calculations import expense, round_half_up_fraction
from app.policy_assistant.contracts import AnswerInputs, CoverRules, ExpenseRules, ReviewedRules
from tests.unit.test_customer_policy_uploads import create_policy
from tests.unit.test_customer_policy_uploads import private_client as private_client
from tests.unit.test_customer_policy_waiting import approve, member, upload


def test_room_proportion_rounds_exact_half_paise() -> None:
    selected = uuid.uuid4()
    refs = [{"document_id": str(uuid.uuid4()), "pdf_page": 1,
             "clause": "Synthetic", "quote": "Synthetic room rule"}]
    rules = ReviewedRules.model_validate({
        "expense": {"member_ids": [selected], "eligibility_scope": "Synthetic charges",
            "eligible_categories": ["room", "surgery"], "excluded_categories": [],
            "copay_basis_points": 0, "deductible_paise": 0, "deductible_basis": "per_claim",
            "room_cap_per_day_paise": 12005, "proportionate_categories": ["surgery"],
            "order": "eligibility_room_deductible_copay", "rounding": "nearest_paise_half_up",
            "references": refs},
        "cover": {"sum_insured_paise": 1000000, "basis": "individual",
            "policy_year_start": "2026-01-01", "policy_year_end": "2026-12-31",
            "member_ids": [selected], "aggregate_deductible_paise": 0,
            "aggregate_basis": "per_member", "references": refs},
    })
    inputs = AnswerInputs.model_validate({
        "as_of": "2026-06-01", "history_confirmed": True, "room_days": 1,
        "room_rate_paise": 118600, "current_claim_reference": "current",
        "bill": [{"category": "room", "amount_paise": 118600},
                 {"category": "surgery", "amount_paise": 59300}],
    })
    result = expense(rules, SimpleNamespace(id=selected), inputs)
    assert result.status == "answered"
    assert result.calculations[1]["result"] == 6003
    assert result.calculations[-1]["inputs"]["eligible_paise"] == 18008
    assert round_half_up_fraction(59300 * 12005, 118600) == 6003


def test_arithmetic_rules_do_not_default_unknown_room_or_aggregate_limits():
    selected = uuid.uuid4()
    refs = [{"document_id": str(uuid.uuid4()), "pdf_page": 1,
             "clause": "Synthetic fixture", "quote": "Synthetic terms"}]
    with pytest.raises(ValidationError) as expense_error:
        ExpenseRules.model_validate({"member_ids": [selected], "eligibility_scope": "Synthetic",
            "eligible_categories": ["room"], "copay_basis_points": 0, "deductible_paise": 0,
            "deductible_basis": "per_claim", "order": "eligibility_room_deductible_copay",
            "rounding": "nearest_paise_half_up", "references": refs})
    assert {item["loc"][0] for item in expense_error.value.errors()} == {
        "room_cap_per_day_paise", "proportionate_categories"}
    with pytest.raises(ValidationError) as cover_error:
        CoverRules.model_validate({"sum_insured_paise": 100000, "basis": "family_floater",
            "policy_year_start": "2026-01-01", "policy_year_end": "2026-12-31",
            "member_ids": [selected], "references": refs})
    assert {item["loc"][0] for item in cover_error.value.errors()} == {
        "aggregate_deductible_paise", "aggregate_basis"}


async def prepared(client, *, annual=False):
    policy = await create_policy(client)
    basis = "policy-year aggregate" if annual else "per-claim"
    wording_text = (
        "Room cap INR 5000 per day; proportionate deduction applies only to surgery. "
        "Medicines are fully eligible. Nonmedical charges are excluded. "
        f"After room adjustments apply INR 10000 {basis} deductible then 10 percent co-payment. "
        "Eligible history uses amounts after room adjustments and before cost sharing."
    )
    schedule_text = "Family shared sum insured INR 500000. Policy year 2026-01-01 to 2026-12-31."
    wording = await upload(client, policy, wording_text)
    schedule = await upload(client, policy, schedule_text, "schedule")
    selected = await member(client, policy)
    second = await member(client, policy)
    refs = [
        {"document_id": document, "pdf_page": 1, "clause": "Synthetic cost rule", "quote": text}
        for document, text in [(wording, wording_text), (schedule, schedule_text)]
    ]
    rules = {
        "expense": {
            "member_ids": [selected, second],
            "eligibility_scope": "Synthetic specified hospital charge categories for the "
            "scheduled members",
            "eligible_categories": ["room", "surgery", "medicines"],
            "excluded_categories": ["nonmedical"],
            "copay_basis_points": 1000,
            "deductible_paise": 1000000,
            "deductible_basis": "policy_year" if annual else "per_claim",
            "room_cap_per_day_paise": 500000,
            "proportionate_categories": ["surgery"],
            "order": "eligibility_room_deductible_copay",
            "rounding": "nearest_paise_half_up",
            "references": refs,
        },
        "cover": {
            "sum_insured_paise": 50000000,
            "basis": "family_floater",
            "policy_year_start": "2026-01-01",
            "policy_year_end": "2026-12-31",
            "member_ids": [selected, second],
            "aggregate_deductible_paise": 1000000 if annual else 0,
            "aggregate_basis": "shared",
            "references": [refs[1]],
        },
    }
    request = {
        "request_key": str(uuid.uuid4()),
        "member_id": selected,
        "question": "How much might I pay for this bill?",
        "inputs": {"as_of": "2026-12-02"},
    }
    held = (await client.post(f"/v1/customer-policies/{policy}/questions", json=request)).json()
    await approve(client, held["review_reference"], rules)
    return policy, selected, second, request, held


async def ask(client, policy, body, **inputs):
    body = {
        **body,
        "request_key": str(uuid.uuid4()),
        "inputs": {**body.get("inputs", {}), **inputs},
    }
    response = await client.post(f"/v1/customer-policies/{policy}/questions", json=body)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.asyncio
async def test_room_deductible_copay_arithmetic_and_missing_inputs(private_client):
    client = private_client[0]
    policy, selected, _, body, held = await prepared(client)
    body["turn_id"] = held["turn_id"]
    missing = await ask(client, policy, body)
    assert missing["missing_inputs"][0]["kind"] == "history"
    missing = await ask(client, policy, body, history_confirmed=True)
    assert missing["missing_inputs"][0]["categories"] == [
        "room",
        "surgery",
        "medicines",
        "nonmedical",
    ]
    bill = [
        {"category": category, "amount_paise": amount}
        for category, amount in [
            ("room", 2000000),
            ("surgery", 10000000),
            ("medicines", 2000000),
            ("nonmedical", 1000000),
        ]
    ]
    missing = await ask(client, policy, body, bill=bill, current_claim_reference="current-1")
    assert missing["missing_inputs"][0]["kind"] == "room"
    answer = await ask(client, policy, body, room_days=2, room_rate_paise=1000000)
    assert answer["status"] == "answered", answer
    assert answer["calculations"][-1]["inputs"]["eligible_paise"] == 8000000
    assert answer["calculations"][-1]["inputs"]["copay_paise"] == 700000
    assert answer["calculations"][-1]["result"] == 8700000
    assert "INR 87,000.00" in answer["explanation"]
    simulation = await client.post(
        f"/v1/customer-policies/{policy}/voice-simulation",
        json={**body, "request_key": str(uuid.uuid4()), "inputs": {}},
    )
    assert simulation.json()["calculations"] == answer["calculations"]
    assert simulation.json()["simulated"] is True


@pytest.mark.asyncio
async def test_shared_balance_aggregate_history_and_wrong_year(private_client):
    client = private_client[0]
    policy, selected, second, body, _ = await prepared(client, annual=True)
    body.update(question="Remaining floater balance and aggregate deductible?", topic="balance")
    claims = [
        {
            "reference": "prior-1",
            "member_id": second,
            "date": "2026-03-01",
            "eligible_paise": 600000,
            "paid_paise": 0,
        }
    ]
    missing = await ask(client, policy, body, claims=claims)
    assert missing["status"] == "needs_input"
    answer = await ask(client, policy, body, history_confirmed=True, claims=claims)
    assert answer["calculations"][0]["result"] == 50000000
    assert answer["calculations"][1]["result"] == 400000
    wrong = await ask(
        client, policy, body, history_confirmed=True, claims=[{**claims[0], "date": "2025-12-31"}]
    )
    assert wrong["status"] == "review_required" and wrong["claims"] == []
    duplicate = await client.post(
        f"/v1/customer-policies/{policy}/questions",
        json={
            **body,
            "request_key": str(uuid.uuid4()),
            "inputs": {"claims": [claims[0], claims[0]]},
        },
    )
    assert duplicate.status_code == 422


@pytest.mark.asyncio
async def test_unknown_bill_category_is_held(private_client):
    client = private_client[0]
    policy, _, _, body, _ = await prepared(client)
    answer = await ask(
        client,
        policy,
        body,
        history_confirmed=True,
        current_claim_reference="current",
        bill=[{"category": "unknown", "amount_paise": 10000}],
    )
    assert answer["status"] == "review_required"
    assert answer["delivery_hold"] is True
    assert answer["calculations"] == []
