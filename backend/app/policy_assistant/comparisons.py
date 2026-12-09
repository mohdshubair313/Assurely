from __future__ import annotations

from collections import defaultdict
from typing import Any

from app.policy_assistant.calculations import Evaluation, hold, need
from app.policy_assistant.contracts import DocumentFact, ReviewedRules

LABELS = {
    "base_ped_wait": "base PED wait",
    "copay_basis_points": "co-payment (basis points)",
    "sum_insured_paise": "purchased cover (paise)",
    "room_cap_paise": "room cap (paise per day)",
}


def conflicts(rules: ReviewedRules) -> Evaluation | None:
    grouped: dict[str, list[DocumentFact]] = defaultdict(list)
    resolved = {resolution.name for resolution in rules.fact_resolutions}
    for fact in rules.document_facts:
        grouped[fact.name].append(fact)
    affected = [
        facts
        for name, facts in grouped.items()
        if name not in resolved and len({fact.value.strip().casefold() for fact in facts}) > 1
    ]
    if not affected:
        return None
    result = hold(
        "The reviewed documents contain a material conflict. A "
        "reviewer must reconcile the cited sides before an "
        "applicable conclusion can be released."
    )
    result.supporting = [
        fact.reference.model_dump(mode="json") for group in affected for fact in group
    ]
    return result


def cis(rules: ReviewedRules, documents: list[Any]) -> Evaluation:
    kinds = {document.id: document.kind for document in documents}
    if "cis" not in kinds.values():
        return need(
            "documents",
            "Upload and process the Customer Information Sheet to "
            "cross-check it against wording and schedule.",
            "documents",
        )
    problem = conflicts(rules)
    if problem:
        return problem
    statements: list[dict[str, Any]] = []
    for name, label in LABELS.items():
        facts = [fact for fact in rules.document_facts if fact.name == name]
        summary = [fact for fact in facts if kinds[fact.reference.document_id] == "cis"]
        main = [
            fact
            for fact in facts
            if kinds[fact.reference.document_id] in {"wording", "schedule", "endorsement"}
        ]
        if summary and main:
            resolution = next((item for item in rules.fact_resolutions if item.name == name), None)
            text = (
                f"CIS cross-check, {label}: "
                + (
                    f"reviewed resolution selects {resolution.value}; {resolution.reason}."
                    if resolution
                    else f"the reviewed documents agree on {main[0].value}."
                )
                + " Only this field and document version were checked; "
                "unlisted fields are not confirmed."
            )
            refs = [fact.reference.model_dump(mode="json") for fact in [*summary, *main]]
            if resolution:
                refs += [ref.model_dump(mode="json") for ref in resolution.references]
            statements.append({"text": text, "references": refs})
    return (
        Evaluation("answered", statements=statements)
        if statements
        else hold(
            "The CIS and policy have no matching reviewed fields "
            "yet. An independent cross-check is required."
        )
    )


def employer(
    left: ReviewedRules,
    right: ReviewedRules,
    left_name: str,
    right_name: str,
    left_policy: str,
    right_policy: str,
    left_verified: str,
    right_verified: str,
) -> Evaluation:
    statements: list[dict[str, Any]] = []
    for name, label in LABELS.items():
        first = [fact for fact in left.document_facts if fact.name == name]
        second = [fact for fact in right.document_facts if fact.name == name]
        if not first or not second:
            continue
        first_resolution = next((item for item in left.fact_resolutions if item.name == name), None)
        second_resolution = next(
            (item for item in right.fact_resolutions if item.name == name), None
        )
        refs = [
            {
                **fact.reference.model_dump(mode="json"),
                "policy_id": policy,
                "last_verified": verified,
            }
            for facts, policy, verified in [
                (first, left_policy, left_verified),
                (second, right_policy, right_verified),
            ]
            for fact in facts
        ]
        for resolution, policy, verified in [
            (first_resolution, left_policy, left_verified),
            (second_resolution, right_policy, right_verified),
        ]:
            if resolution:
                refs += [
                    {**ref.model_dump(mode="json"), "policy_id": policy, "last_verified": verified}
                    for ref in resolution.references
                ]
        first_value = first_resolution.value if first_resolution else first[0].value
        second_value = second_resolution.value if second_resolution else second[0].value
        statements.append(
            {
                "text": f"{label}: {left_name} records {first_value}; "
                f"{right_name} records {second_value}. "
                "This compares reviewed fields for the selected covered "
                "members, not combined payable cover or a purchase "
                "recommendation. Unlisted benefits and job-exit "
                "continuity are not established.",
                "references": refs,
            }
        )
    return (
        Evaluation("answered", statements=statements)
        if statements
        else hold(
            "These policies need corresponding member-applicable reviewed facts before comparison."
        )
    )
