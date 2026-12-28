"""Evidence-bound life facts, without underwriting or generated numeric advice."""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from app.policy_assistant.calculations import Evaluation, hold, need
from app.policy_assistant.life_contracts import (
    LifeEvidenceContext,
    LifeInputs,
    LifeReviewedRules,
)


def evaluate_life(
    rules: LifeReviewedRules,
    context: LifeEvidenceContext,
    inputs: LifeInputs,
    *,
    now: datetime,
) -> Evaluation:
    """Evaluate trusted reviewed facts only; not a claim eligibility decision.

    Integration must invoke existing exact-quote, consent and owner gates first.
    No graph routing, database writes or review approval occurs here.
    """
    times = (now, context.approved_at, context.expires_at)
    if any(value.tzinfo is None or value.utcoffset() is None for value in times):
        return hold("A timezone-aware review validity window is required.")
    if context.owner_id != context.requester_id or inputs.member_id != context.member_id:
        return hold("The policy owner and selected member must match this request.")
    if context.reviewer_id == context.owner_id:
        return hold("An independent authorized review is required.")
    if (
        not context.approved
        or not context.exact_quotes_verified
        or not context.approved_at <= now < context.expires_at
        or context.expires_at - context.approved_at > timedelta(days=30)
        or context.last_verified > context.approved_at.date()
    ):
        return hold("Current independent approval and verified exact source wording are required.")
    if (
        rules.product_uin != context.product_uin
        or rules.wording_version != context.wording_version
        or rules.selected_option != context.selected_option
        or rules.revision != context.revision
        or {item.document_id: item for item in rules.documents}
        != {item.document_id: item for item in context.documents}
        or len({item.document_id for item in context.documents}) != len(context.documents)
    ):
        return hold("The approved product, selected option and document revision must match.")
    if rules.unresolved:
        return hold("Resolve the outstanding evidence conflicts before using this rule.")
    rule = next((item for item in rules.rules if item.topic == inputs.topic), None)
    if rule is None:
        return hold("This topic needs a reviewed rule for the selected policy option.")
    result: dict[str, Any] = {"topic": rule.topic, "claim": rule.explanation}
    if inputs.topic == "benefits":
        if rule.benefit_paise is not None:
            result["reviewed_benefit_paise"] = rule.benefit_paise
        result["claim_eligibility_determined"] = False
    elif inputs.topic in {"grace", "lapse"}:
        if inputs.premium_due is None:
            return need("premium_due", "What is the scheduled premium due date?")
        if rule.grace_days is None or rule.grace_last_day_included is None:
            return hold("The grace period and its final-day convention need reviewed evidence.")
        if inputs.premium_status == "unknown":
            return need("premium_status", "Is this scheduled premium paid or unpaid?", "choice")
        try:
            final_day = inputs.premium_due + timedelta(days=rule.grace_days)
        except OverflowError:
            return hold("The premium due date is outside the supported calendar range.")
        elapsed = inputs.as_of > final_day if rule.grace_last_day_included else (
            inputs.as_of >= final_day
        )
        result.update(
            grace_final_day=final_day.isoformat(),
            grace_last_day_included=rule.grace_last_day_included,
            premium_status=inputs.premium_status,
            period_status=(
                "not_due" if inputs.as_of < inputs.premium_due else
                "elapsed" if elapsed else "within_grace"
            ),
            insurer_policy_status=inputs.insurer_status,
            lapse_determined=False,
        )
    elif inputs.topic == "revival":
        if inputs.insurer_status == "revived":
            reference = inputs.insurer_status_reference
            if (
                reference is None
                or context.insurer_revival_reference != reference
                or context.insurer_revival_confirmed_on != inputs.as_of
                or reference.document_id not in {item.document_id for item in context.documents}
                or reference not in rule.references
                or inputs.insurer_status_as_of != inputs.as_of
            ):
                return hold("A reviewed insurer revival confirmation for this date is required.")
            result["revival_status"] = "insurer_confirmed"
        else:
            if inputs.first_unpaid_premium_due is None:
                return need(
                    "first_unpaid_premium_due", "When was the first unpaid premium due?"
                )
            if rule.revival_window_days is None:
                return hold("The applicable revival window needs reviewed evidence.")
            try:
                deadline = inputs.first_unpaid_premium_due + timedelta(
                    days=rule.revival_window_days
                )
            except OverflowError:
                return hold("The first unpaid due date is outside the supported calendar range.")
            result.update(
                revival_window_end=deadline.isoformat(),
                revival_status="requires_insurer_confirmation",
                window_status=(
                    "not_started" if inputs.as_of < inputs.first_unpaid_premium_due else
                    "within_window" if inputs.as_of <= deadline else "outside_window"
                ),
                premium_payment_establishes_revival=False,
            )
    result.update(
        references=[reference.model_dump(mode="json") for reference in rule.references],
        last_verified=context.last_verified.isoformat(),
        product_uin=rules.product_uin,
        wording_version=rules.wording_version,
        selected_option=rules.selected_option,
        review_revision=rules.revision,
    )
    explanation = rule.explanation
    if "reviewed_benefit_paise" in result:
        amount = result["reviewed_benefit_paise"]
        explanation += f" Reviewed scheduled benefit: INR {amount // 100}.{amount % 100:02d}."
        explanation += " This does not determine claim eligibility."
    if "grace_final_day" in result:
        explanation += f" Calculated grace boundary: {result['grace_final_day']}."
        explanation += f" Boundary day included: {rule.grace_last_day_included}."
        explanation += " This calculation does not establish the insurer's policy status."
    if "revival_window_end" in result:
        explanation += f" Calculated revival window end: {result['revival_window_end']}."
        explanation += (" Premium payment does not establish revival; "
                        "insurer confirmation is required.")
    return Evaluation("answered", statements=[{**result, "text": explanation}])
