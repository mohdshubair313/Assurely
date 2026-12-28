from __future__ import annotations

import calendar
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from app.policy_assistant.contracts import AnswerInputs, ReviewedRules


@dataclass
class Evaluation:
    status: str
    explanation: str = ""
    statements: list[dict[str, Any]] = field(default_factory=list[dict[str, Any]])
    missing: list[dict[str, Any]] = field(default_factory=list[dict[str, Any]])
    calculations: list[dict[str, Any]] = field(default_factory=list[dict[str, Any]])
    supporting: list[dict[str, Any]] = field(default_factory=list[dict[str, Any]])


def need(key: str, label: str, kind: str = "date") -> Evaluation:
    return Evaluation("needs_input", label, missing=[{"key": key, "label": label, "kind": kind}])


def hold(reason: str) -> Evaluation:
    return Evaluation("review_required", reason)


def anniversary(start: date, count: int, unit: str) -> date:
    if unit == "days":
        return start + timedelta(days=count)
    months = start.year * 12 + start.month - 1 + count
    year, month_index = divmod(months, 12)
    month = month_index + 1
    return date(year, month, min(start.day, calendar.monthrange(year, month)[1]))


def waiting(rules: ReviewedRules, member: Any, inputs: AnswerInputs) -> Evaluation:
    benefit = inputs.benefit.strip().casefold()
    condition = (inputs.condition or "").strip().casefold()
    relevant = [
        rule
        for rule in rules.waits
        if rule.benefit.casefold() == benefit and rule.member_id in {None, member.id}
    ]
    disclosed = {
        item.get("condition", "").casefold() for item in member.details.get("disclosures", [])
    }
    if not condition and any(
        rule.condition and rule.condition.casefold() in disclosed for rule in relevant
    ):
        return need(
            "condition", "Which declared condition is this waiting-period question about?", "text"
        )
    applicable = [
        rule
        for rule in relevant
        if rule.benefit.casefold() == benefit
        and rule.member_id in {None, member.id}
        and (rule.condition is None or rule.condition.casefold() == condition)
    ]
    specific = [rule for rule in applicable if rule.condition and rule.supersedes_base]
    if specific:
        applicable = specific
    if not applicable:
        return hold(
            "The selected benefit or condition needs an applicable reviewed waiting-period clause."
        )
    if len({(rule.period.count, rule.period.unit, rule.anchor) for rule in applicable}) != 1:
        return hold("More than one applicable waiting-period rule needs reconciliation.")
    rule = applicable[0]
    if rule.period.count > (36500 if rule.period.unit == "days" else 1200):
        return hold("The waiting-period duration needs review.")
    if rule.condition:
        from app.policy_assistant.conditions import member_disclosures

        disclosures, _complete = member_disclosures(member, inputs)
        if not any(item.get("condition", "").casefold() == condition for item in disclosures):
            return need(
                "disclosures",
                "Declare this selected member's condition before applying its specific clause.",
                "disclosures",
            )
    anchor = rule.anchor
    supplied_start = (
        inputs.policy_start
        if anchor == "policy_start"
        else inputs.coverage_start or member.details.get("coverage_start")
    )
    dated = [
        item
        for item in rules.coverage_dates
        if item.anchor == anchor and item.member_id in {None, member.id}
    ]
    if len({item.date for item in dated}) > 1:
        return hold("Applicable coverage-start records need reconciliation.")
    if dated and supplied_start and str(supplied_start) != str(dated[0].date):
        return hold(
            "The supplied start date differs from the reviewed schedule or endorsement date."
        )
    if dated:
        supplied_start = dated[0].date
    if not supplied_start:
        return (
            need("policy_start", "What is the policy start date shown on your schedule?")
            if anchor == "policy_start"
            else need(
                "coverage_start",
                "What is this member's initial coverage start date for this policy?",
            )
        )
    start = (
        date.fromisoformat(supplied_start) if isinstance(supplied_start, str) else supplied_start
    )
    credits = [
        credit
        for credit in rules.continuity_credits
        if credit.member_id == member.id and credit.benefit.casefold() == benefit
    ]
    if len(credits) > 1:
        return hold("Continuity-credit records need reconciliation.")
    credit_days = credits[0].days if credits else 0
    if inputs.declared_credit_days is not None and inputs.declared_credit_days != credit_days:
        return hold(
            "The declared continuity credit needs matching schedule or endorsement evidence."
        )
    try:
        end = max(
            start,
            anniversary(start, rule.period.count, rule.period.unit) - timedelta(days=credit_days),
        )
    except (ValueError, OverflowError):
        return hold("The supplied date and duration need review.")
    as_of = inputs.as_of or date.today()
    refs = [ref.model_dump(mode="json") for match in applicable for ref in match.references]
    refs += [ref.model_dump(mode="json") for credit in credits for ref in credit.references]
    refs += [ref.model_dump(mode="json") for item in dated for ref in item.references]
    elapsed = as_of >= end
    text = (
        f"For the selected member, the {rule.benefit} waiting period "
        f"completes on {end.isoformat()}, "
        f"using a {rule.period.count} {rule.period.unit.replace('_', ' ')} period, "
        f"the supplied start date {start.isoformat()} and {credit_days} documented credit days. "
        f"It {'has completed' if elapsed else 'has not completed'} as of {as_of.isoformat()}. "
        f"The start date is {'from reviewed documents' if dated else 'customer supplied'}; "
        "this calculation does not confirm claim eligibility or other benefits' waiting periods."
    )
    return Evaluation(
        "answered",
        statements=[{"text": text, "references": refs}],
        calculations=[
            {
                "label": "Waiting-period completion",
                "expression": "max(start, anniversary(start, period) - documented credit days)",
                "inputs": {
                    "coverage_start": start.isoformat(),
                    "period_count": rule.period.count,
                    "anchor": anchor,
                    "start_source": "reviewed_document" if dated else "customer_supplied",
                    "period_unit": rule.period.unit,
                    "documented_credit_days": credit_days,
                    "as_of": as_of.isoformat(),
                },
                "result": end.isoformat(),
            }
        ],
    )


def money(paise: int) -> str:
    return f"INR {Decimal(paise) / 100:,.2f}"


def rounded(value: Decimal) -> int:
    return int(value.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def round_half_up_fraction(numerator: int, denominator: int) -> int:
    """Round a nonnegative rational amount to the nearest paise without precision loss."""
    if numerator < 0 or denominator <= 0:
        raise ValueError("Expected a nonnegative amount and positive denominator")
    return (2 * numerator + denominator) // (2 * denominator)


def refs_for(*groups: Any) -> list[dict[str, Any]]:
    return [ref.model_dump(mode="json") for group in groups if group for ref in group.references]


def confirmed_history(rules: ReviewedRules, member: Any, inputs: AnswerInputs) -> Evaluation | None:
    cover = rules.cover
    if cover is None or member.id not in cover.member_ids:
        return hold(
            "A reviewed schedule must establish this member's cover, policy year and balance basis."
        )
    as_of = inputs.as_of or date.today()
    if not cover.policy_year_start <= as_of <= cover.policy_year_end:
        return hold(
            "The selected date is outside the reviewed policy year. "
            "Supply the applicable schedule for review."
        )
    if not inputs.history_confirmed:
        return need(
            "history_confirmed",
            "Confirm all paid claims and eligible deductible "
            "amounts for every covered member in this policy year, "
            "including zero claims.",
            "history",
        )
    for claim in inputs.claims:
        if (
            claim.member_id not in cover.member_ids
            or not cover.policy_year_start <= claim.date <= as_of
        ):
            return hold(
                "Claim history contains an uncovered member, future "
                "claim or date outside the selected policy year."
            )
    relevant = [
        claim
        for claim in inputs.claims
        if cover.basis == "family_floater" or claim.member_id == member.id
    ]
    if sum(claim.paid_paise for claim in relevant) > cover.sum_insured_paise:
        return hold(
            "Confirmed paid claims exceed the reviewed cover. "
            "Restoration or corrections need review."
        )
    return None


def balances(rules: ReviewedRules, member: Any, inputs: AnswerInputs) -> tuple[int, int, int]:
    cover = rules.cover
    assert cover is not None
    paid = sum(
        claim.paid_paise
        for claim in inputs.claims
        if cover.basis == "family_floater" or claim.member_id == member.id
    )
    eligible = sum(
        claim.eligible_paise
        for claim in inputs.claims
        if cover.aggregate_basis == "shared" or claim.member_id == member.id
    )
    return (
        cover.sum_insured_paise - paid,
        max(0, cover.aggregate_deductible_paise - eligible),
        eligible,
    )


def balance(rules: ReviewedRules, member: Any, inputs: AnswerInputs) -> Evaluation:
    problem = confirmed_history(rules, member, inputs)
    if problem:
        return problem
    cover = rules.cover
    assert cover is not None
    remaining, deductible, eligible = balances(rules, member, inputs)
    text = (
        f"For {cover.policy_year_start} through {cover.policy_year_end}, "
        f"the {cover.basis.replace('_', ' ')} "
        f"balance is {money(remaining)} using your confirmed paid-claim history. "
        f"The remaining {cover.aggregate_basis.replace('_', ' ')} aggregate deductible "
        f"is {money(deductible)}. "
        "This is a customer-confirmed calculation, not a live "
        "insurer balance; unreported claims or restoration are "
        "not assumed."
    )
    return Evaluation(
        "answered",
        statements=[{"text": text, "references": refs_for(cover)}],
        calculations=[
            {
                "label": "Remaining cover (paise)",
                "expression": "purchased cover - confirmed paid claims",
                "inputs": {
                    "purchased_cover_paise": cover.sum_insured_paise,
                    "confirmed_paid_paise": cover.sum_insured_paise - remaining,
                    "policy_year_start": str(cover.policy_year_start),
                    "policy_year_end": str(cover.policy_year_end),
                },
                "result": remaining,
            },
            {
                "label": "Remaining aggregate deductible (paise)",
                "expression": "max(0, annual aggregate deductible - confirmed eligible amounts)",
                "inputs": {
                    "aggregate_deductible_paise": cover.aggregate_deductible_paise,
                    "confirmed_eligible_paise": eligible,
                    "aggregate_basis": cover.aggregate_basis,
                },
                "result": deductible,
            },
        ],
    )


def expense(rules: ReviewedRules, member: Any, inputs: AnswerInputs) -> Evaluation:
    rule = rules.expense
    if rule is None or member.id not in rule.member_ids:
        return hold(
            "Eligible charges and the order of room, deductible and "
            "co-payment rules need a member-applicable review."
        )
    problem = confirmed_history(rules, member, inputs)
    if problem:
        return problem
    cover = rules.cover
    assert cover is not None
    if (
        rule.deductible_basis == "policy_year"
        and rule.deductible_paise != cover.aggregate_deductible_paise
    ):
        return hold("The expense deductible and reviewed annual aggregate deductible disagree.")
    if rule.deductible_basis == "per_claim" and cover.aggregate_deductible_paise:
        return hold("A policy with both per-claim and aggregate deductibles "
        "needs a reviewed interaction rule.")
    if not inputs.bill or not inputs.current_claim_reference:
        result = need(
            "bill",
            "Add this bill's reference and itemised charges in INR using the reviewed categories.",
            "bill",
        )
        result.missing[0]["categories"] = rule.eligible_categories + rule.excluded_categories
        return result
    if any(claim.reference == inputs.current_claim_reference for claim in inputs.claims):
        return hold(
            "The current bill is also in the previous claim "
            "history. Resolve this duplicate before calculating."
        )
    categories = set(rule.eligible_categories + rule.excluded_categories)
    if any(line.category not in categories for line in inputs.bill):
        return hold(
            "Some bill categories have no reviewed eligibility "
            "rule. No expense estimate has been released."
        )
    if len({line.category for line in inputs.bill}) != len(inputs.bill):
        return hold("Combine duplicate bill categories before calculating this bill.")
    ratio_numerator, ratio_denominator = 1, 1
    if rule.room_cap_per_day_paise is not None:
        if inputs.room_days is None or inputs.room_rate_paise is None:
            return need(
                "room", "Give the number of room days and actual room rate per day in INR.", "room"
            )
        room = next((line for line in inputs.bill if line.category == "room"), None)
        if room is None or room.amount_paise != inputs.room_days * inputs.room_rate_paise:
            return hold(
                "The room bill must match the supplied days multiplied by the actual daily rate."
            )
        ratio_numerator = min(rule.room_cap_per_day_paise, inputs.room_rate_paise)
        ratio_denominator = inputs.room_rate_paise
    ratio = Decimal(ratio_numerator) / ratio_denominator
    steps: list[dict[str, Any]] = []
    eligible = 0
    bill_total = sum(line.amount_paise for line in inputs.bill)
    for line in inputs.bill:
        allowed = line.amount_paise if line.category in rule.eligible_categories else 0
        if line.category == "room" and rule.room_cap_per_day_paise is not None:
            allowed = min(allowed, rule.room_cap_per_day_paise * (inputs.room_days or 0))
        elif line.category in rule.proportionate_categories:
            allowed = round_half_up_fraction(allowed * ratio_numerator, ratio_denominator)
        eligible += allowed
        steps.append(
            {
                "label": f"{line.category}: eligible amount (paise)",
                "expression": "reviewed eligibility, then room cap or specified "
                "proportionate ratio; half-up per line",
                "inputs": {"bill_paise": line.amount_paise, "room_ratio": str(ratio),
                           "room_ratio_numerator": ratio_numerator,
                           "room_ratio_denominator": ratio_denominator},
                "result": allowed,
            }
        )
    remaining, aggregate_remaining, _eligible_history = balances(rules, member, inputs)
    deductible = min(
        eligible,
        aggregate_remaining if rule.deductible_basis == "policy_year" else rule.deductible_paise,
    )
    after_deductible = eligible - deductible
    copay = rounded(Decimal(after_deductible) * rule.copay_basis_points / 10000)
    insurer = min(remaining, after_deductible - copay)
    customer = bill_total - insurer
    text = (
        f"Illustrative customer expense: {money(customer)} from a bill of {money(bill_total)}. "
        f"Eligible charges after the documented room rules: {money(eligible)}; "
        f"deductible: {money(deductible)}; co-payment after deductible: {money(copay)}. "
        f"The illustrative insurer share is {money(insurer)}, "
        f"limited by the confirmed remaining cover of {money(remaining)}. "
        f"Reviewed eligibility scope: {rule.eligibility_scope}. "
        "This uses your bill and confirmed claim history, not a "
        "claim approval or settlement promise."
    )
    steps.append(
        {
            "label": "Illustrative customer expense (paise)",
            "expression": "bill - min(remaining cover, eligible after room rules "
            "- deductible - co-payment)",
            "inputs": {
                "bill_paise": bill_total,
                "eligible_paise": eligible,
                "deductible_paise": deductible,
                "copay_basis_points": rule.copay_basis_points,
                "copay_paise": copay,
                "remaining_cover_paise": remaining,
                "insurer_share_paise": insurer,
            },
            "result": customer,
        }
    )
    return Evaluation(
        "answered",
        statements=[{"text": text, "references": refs_for(rule, cover)}],
        calculations=steps,
    )
