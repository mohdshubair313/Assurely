from __future__ import annotations

from typing import Any

from app.policy_assistant.calculations import Evaluation, hold, need, refs_for
from app.policy_assistant.contracts import AnswerInputs, ReviewedRules


def member_disclosures(member: Any, inputs: AnswerInputs) -> tuple[list[dict[str, Any]], bool]:
    values: list[dict[str, Any]] = (
        [item.model_dump(mode="json") for item in inputs.disclosures]
        if inputs.disclosures is not None
        else member.details.get("disclosures", [])
    )
    complete = bool(
        inputs.disclosures_complete
        if inputs.disclosures_complete is not None
        else member.details.get("disclosures_complete", False)
    )
    return values, complete


def proposal_status(value: bool | None) -> str:
    return {True: "confirmed by you", False: "not confirmed as disclosed", None: "unknown"}[value]


def disclosures(rules: ReviewedRules, member: Any, inputs: AnswerInputs) -> Evaluation:
    guidance = rules.disclosure_guidance
    if guidance is None:
        return hold(
            "Disclosure requirements need a reviewed policy clause; "
            "no complete proposal assessment is implied."
        )
    declared, complete = member_disclosures(member, inputs)
    if not complete:
        return need(
            "disclosures",
            "Confirm this selected member's conditions, diagnosis "
            "dates, treatment and proposal-disclosure status.",
            "disclosures",
        )
    summary = (
        "; ".join(
            f"{item['condition']}: diagnosed {item.get('diagnosed_on') or 'date not supplied'}, "
            f"treatment {item.get('treatment') or 'not supplied'}, proposal disclosure "
            f"{proposal_status(item.get('disclosed_in_proposal'))}"
            for item in declared
        )
        or "you supplied no conditions"
    )
    return Evaluation(
        "answered",
        statements=[
            {
                "text": f"Reviewed disclosure requirement: {guidance.requirements}. "
                f"Your selected-member record: {summary}. "
                "This records your declarations only; it does not "
                "verify the insurer's proposal or confirm claim "
                "eligibility. "
                "Any missing or incorrect proposal disclosure needs "
                "clarification with the insurer.",
                "references": refs_for(guidance),
            }
        ],
    )


def exclusions(rules: ReviewedRules, member: Any, inputs: AnswerInputs) -> Evaluation:
    if not inputs.condition:
        return need(
            "condition",
            "Which condition or treatment should be checked against this member's exclusions?",
            "text",
        )
    condition = inputs.condition.casefold()
    mentioned = [rule for rule in rules.exclusions if rule.condition.casefold() == condition]
    if not mentioned:
        return hold(
            "No reviewed exclusion rule establishes whether this "
            "condition applies to the selected member."
        )
    declared, complete = member_disclosures(member, inputs)
    if not complete:
        return need(
            "disclosures",
            "Confirm the selected member's medical disclosures before checking applicability.",
            "disclosures",
        )
    applicable = [rule for rule in mentioned if rule.member_id in {None, member.id}]
    declared_conditions = {item["condition"].casefold() for item in declared}
    if condition not in declared_conditions or not applicable:
        result = hold(
            "A clause mentions this condition, but its "
            "applicability to the selected member is not "
            "established. Review is required; mention alone does "
            "not establish an exclusion."
        )
        result.supporting = refs_for(*mentioned)
        return result
    if (
        any(rule.effect == "review" for rule in applicable)
        or len({rule.effect for rule in applicable}) != 1
    ):
        result = hold(
            "The condition's member-specific exclusions or exceptions need reconciliation."
        )
        result.supporting = refs_for(*applicable)
        return result
    rule = applicable[0]
    return Evaluation(
        "answered",
        statements=[
            {
                "text": f"For your selected member's declared {inputs.condition}, "
                f"the reviewed clause effect is '{rule.effect}'. "
                f"{rule.explanation} This is limited to the reviewed condition and member "
                f"scope, not a claim decision or confirmation of other "
                f"benefits.",
                "references": refs_for(*applicable),
            }
        ],
    )
