from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from pydantic import ValidationError

from app.policy_assistant.contracts import Reference, ReviewedRules
from app.policy_assistant.life_calculations import evaluate_life
from app.policy_assistant.life_contracts import (
    LifeDocumentBinding,
    LifeEvidenceContext,
    LifeInputs,
    LifeReviewedRules,
    LifeRule,
    LifeTopic,
)

NOW = datetime(2026, 12, 25, 12, tzinfo=UTC)


def fixture(topic: LifeTopic = "benefits") -> tuple[
    LifeReviewedRules, LifeEvidenceContext, LifeInputs
]:
    """Synthetic rules: these are not the terms of an actual insurer product."""
    owner, member = uuid.uuid4(), uuid.uuid4()
    documents = [
        LifeDocumentBinding(document_id=uuid.uuid4(), kind=kind, sha256=char * 64)
        for kind, char in (("wording", "a"), ("schedule", "b"))
    ]
    reference = Reference(
        document_id=documents[0].document_id,
        pdf_page=1,
        clause="Synthetic test clause",
        quote="Synthetic example only; not insurer wording.",
    )
    rule = LifeRule(
        topic=topic, explanation="Synthetic reviewed test fact.", references=[reference]
    )
    if topic == "benefits":
        rule.benefit_paise = 123456789
        rule.references.append(
            reference.model_copy(update={"document_id": documents[1].document_id})
        )
    if topic in {"grace", "lapse"}:
        rule.grace_days = 30
        rule.grace_last_day_included = True
    if topic == "revival":
        rule.revival_window_days = 365
    rules = LifeReviewedRules(
        product_uin="SYNTHETIC-NOT-PRODUCTION",
        wording_version="fixture-1",
        selected_option="fixture-option",
        revision=1,
        documents=documents,
        rules=[rule],
    )
    context = LifeEvidenceContext(
        owner_id=owner, requester_id=owner, reviewer_id=uuid.uuid4(), member_id=member,
        product_uin=rules.product_uin, wording_version=rules.wording_version,
        selected_option=rules.selected_option, revision=1, documents=documents,
        approved=True, exact_quotes_verified=True,
        approved_at=NOW - timedelta(days=1), expires_at=NOW + timedelta(days=7),
        last_verified=NOW.date() - timedelta(days=1),
    )
    return rules, context, LifeInputs(topic=topic, member_id=member, as_of=NOW.date())


@pytest.mark.parametrize("topic", ["benefits", "exclusions", "declarations"])
def test_fact_has_exact_source_and_verification(topic: LifeTopic) -> None:
    rules, context, inputs = fixture(topic)
    result = evaluate_life(rules, context, inputs, now=NOW)
    assert result.status == "answered"
    assert result.statements[0]["references"][0]["quote"] == rules.rules[0].references[0].quote
    assert result.statements[0]["last_verified"] == context.last_verified.isoformat()
    if topic == "benefits":
        assert result.statements[0]["reviewed_benefit_paise"] == 123456789
        assert result.statements[0]["claim_eligibility_determined"] is False


@pytest.mark.parametrize("field,value", [
    ("approved", False), ("exact_quotes_verified", False),
    ("expires_at", NOW), ("approved_at", NOW + timedelta(seconds=1)),
    ("expires_at", NOW + timedelta(days=31)),
    ("selected_option", "different"), ("wording_version", "different"),
    ("product_uin", "different"), ("revision", 2),
    ("last_verified", NOW.date() + timedelta(days=1)),
    ("approved_at", NOW.replace(tzinfo=None)),
])
def test_invalid_approval_or_product_is_held(field: str, value: object) -> None:
    rules, context, inputs = fixture()
    context = context.model_copy(update={field: value})
    result = evaluate_life(rules, context, inputs, now=NOW)
    assert result.status == "review_required"
    assert not result.statements


@pytest.mark.parametrize("violation", ["owner", "reviewer", "member", "hash", "unresolved"])
def test_private_binding_mismatch_is_held(violation: str) -> None:
    rules, context, inputs = fixture()
    if violation == "owner":
        context.requester_id = uuid.uuid4()
    elif violation == "reviewer":
        context.reviewer_id = context.owner_id
    elif violation == "member":
        inputs.member_id = uuid.uuid4()
    elif violation == "hash":
        context = context.model_copy(deep=True)
        context.documents[0].sha256 = "c" * 64
    else:
        rules.unresolved = ["Conflicting source"]
    assert evaluate_life(rules, context, inputs, now=NOW).status == "review_required"


@pytest.mark.parametrize("topic", ["grace", "lapse"])
def test_grace_boundaries_do_not_invent_lapse(topic: LifeTopic) -> None:
    rules, context, inputs = fixture(topic)
    assert evaluate_life(rules, context, inputs, now=NOW).missing[0]["key"] == "premium_due"
    inputs.premium_due = inputs.as_of - timedelta(days=30)
    assert evaluate_life(rules, context, inputs, now=NOW).missing[0]["key"] == "premium_status"
    inputs.premium_status = "unpaid"
    result = evaluate_life(rules, context, inputs, now=NOW)
    assert result.statements[0]["period_status"] == "within_grace"
    rules.rules[0].grace_last_day_included = False
    result = evaluate_life(rules, context, inputs, now=NOW)
    assert result.statements[0]["period_status"] == "elapsed"
    assert result.statements[0]["lapse_determined"] is False


def test_payment_is_not_revival_and_confirmation_is_evidence_bound() -> None:
    rules, context, inputs = fixture("revival")
    inputs.premium_status = "paid"
    assert evaluate_life(rules, context, inputs, now=NOW).status == "needs_input"
    inputs.first_unpaid_premium_due = inputs.as_of - timedelta(days=365)
    result = evaluate_life(rules, context, inputs, now=NOW)
    assert result.statements[0]["premium_payment_establishes_revival"] is False
    assert result.statements[0]["window_status"] == "within_window"
    inputs.insurer_status = "revived"
    assert evaluate_life(rules, context, inputs, now=NOW).status == "review_required"
    inputs.insurer_status_as_of = inputs.as_of
    inputs.insurer_status_reference = rules.rules[0].references[0]
    assert evaluate_life(rules, context, inputs, now=NOW).status == "review_required"
    context.insurer_revival_confirmed_on = inputs.as_of
    context.insurer_revival_reference = inputs.insurer_status_reference
    assert evaluate_life(rules, context, inputs, now=NOW).statements[0]["revival_status"] == (
        "insurer_confirmed"
    )
    inputs.insurer_status_reference = inputs.insurer_status_reference.model_copy(
        update={"quote": "A different, unchecked quote"}
    )
    assert evaluate_life(rules, context, inputs, now=NOW).status == "review_required"


def test_contract_requires_schedule_and_known_source() -> None:
    rules, _, _ = fixture()
    data = rules.model_dump()
    data["documents"] = data["documents"][:1]
    with pytest.raises(ValidationError):
        LifeReviewedRules.model_validate(data)
    rules.rules[0].references[0].document_id = uuid.uuid4()
    with pytest.raises(ValidationError):
        LifeReviewedRules.model_validate(rules.model_dump())


def test_health_contract_remains_compatible_and_rejects_life_payload() -> None:
    assert ReviewedRules().waits == []
    rules, _, _ = fixture()
    with pytest.raises(ValidationError):
        ReviewedRules.model_validate(rules.model_dump())


@pytest.mark.parametrize("topic", ["grace", "revival"])
def test_calendar_overflow_is_held(topic: LifeTopic) -> None:
    rules, context, inputs = fixture(topic)
    inputs.premium_due = date.max
    inputs.first_unpaid_premium_due = date.max
    inputs.premium_status = "unpaid"
    assert evaluate_life(rules, context, inputs, now=NOW).status == "review_required"


@pytest.mark.parametrize("topic", ["grace", "lapse", "revival"])
def test_missing_numeric_rule_does_not_invent_default(topic: LifeTopic) -> None:
    rules, context, inputs = fixture(topic)
    rules.rules[0].grace_days = None
    rules.rules[0].revival_window_days = None
    inputs.premium_due = inputs.as_of
    inputs.first_unpaid_premium_due = inputs.as_of
    inputs.premium_status = "unpaid"
    assert evaluate_life(rules, context, inputs, now=NOW).status == "review_required"


@pytest.mark.parametrize("amount", [True, 1.5, "500", -1, 0])
def test_benefit_amount_requires_positive_integer_paise(amount: object) -> None:
    rules, _, _ = fixture()
    data = rules.rules[0].model_dump()
    data["benefit_paise"] = amount
    with pytest.raises(ValidationError):
        LifeRule.model_validate(data)


def test_unreviewed_topic_and_missing_benefit_amount_remain_distinct() -> None:
    rules, context, inputs = fixture()
    rules.rules[0].benefit_paise = None
    result = evaluate_life(rules, context, inputs, now=NOW)
    assert "reviewed_benefit_paise" not in result.statements[0]
    inputs.topic = "revival"
    assert evaluate_life(rules, context, inputs, now=NOW).status == "review_required"


def test_numeric_benefit_needs_selected_schedule_reference() -> None:
    rules, _, _ = fixture()
    rules.rules[0].references = rules.rules[0].references[:1]
    with pytest.raises(ValidationError):
        LifeReviewedRules.model_validate(rules.model_dump())
