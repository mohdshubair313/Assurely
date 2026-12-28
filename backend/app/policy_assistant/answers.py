from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.policy_review_store import WorkflowError
from app.models.db.customer_policy import (
    CustomerMember,
    CustomerPolicy,
    CustomerPolicyTurn,
    CustomerQuestionRequest,
)
from app.policy_assistant import calculations, comparisons, conditions, reviews, store
from app.policy_assistant.contracts import AnswerInputs, QuestionCommand, json_value
from app.policy_assistant.guardrails import approve_report


def topic_for(question: str) -> str:
    text = question.casefold()
    for topic, words in (
        ("cashless", ("cashless", "network hospital")),
        ("employer_compare", ("employer", "corporate")),
        ("cis_compare", ("cis", "customer information")),
        ("balance", ("balance", "remaining cover", "aggregate deductible", "floater")),
        ("waiting_period", ("waiting", "wait end", "ped")),
        ("expense", ("bill", "pay", "co-pay", "copay", "deductible", "room rent")),
        ("disclosures", ("disclos", "medical history")),
        ("exclusions", ("exclu", "covered", "condition")),
    ):
        if any(word in text for word in words):
            return topic
    return "unknown"


async def member_for(
    db: AsyncSession, policy: CustomerPolicy, member_id: uuid.UUID
) -> CustomerMember:
    member = await db.scalar(
        select(CustomerMember).where(
            CustomerMember.id == member_id,
            CustomerMember.policy_id == policy.id,
            CustomerMember.owner_id == policy.owner_id,
        )
    )
    if member is None:
        raise WorkflowError(404, "Select a member belonging to this private policy.")
    return member


async def evaluate(
    db: AsyncSession, policy: CustomerPolicy, turn: CustomerPolicyTurn, *, simulated: bool = False
) -> dict[str, Any]:
    member = await member_for(db, policy, turn.member_id)
    inputs = (AnswerInputs() if policy.product_kind == "life"
              else AnswerInputs.model_validate(turn.inputs))
    documents = await store.documents(db, policy)
    comparison_policy: CustomerPolicy | None = None
    review = None
    evidence = None
    approvals: list[tuple[CustomerPolicy, datetime]] = []
    if not {"wording", "schedule"} <= {
        document.kind for document in documents if document.state == "ready"
    }:
        result = calculations.need(
            "documents", "Upload and process both the wording and personal schedule.", "documents"
        )
    elif any(document.state != "ready" for document in documents):
        result = calculations.need(
            "documents", "Finish processing, retry or remove incomplete documents.", "documents"
        )
    elif policy.product_kind == "life":
        from app.policy_assistant.life_calculations import evaluate_life
        from app.policy_assistant.life_contracts import LifeInputs
        from app.policy_assistant.life_review import active_life_rules

        active_life = await active_life_rules(db, policy, member.id)
        if active_life is None:
            result = calculations.hold("This life policy needs independent evidence review.")
        elif not turn.inputs.get("life_inputs"):
            result = calculations.need("life_inputs", "Select a life topic and assessment date.")
        else:
            life_rules, life_context, evidence = active_life
            approvals.append((policy, life_context.expires_at))
            result = evaluate_life(life_rules, life_context,
                                   LifeInputs.model_validate(turn.inputs["life_inputs"]),
                                   now=store.now())
    elif turn.topic == "cashless":
        result = calculations.Evaluation(
            "unavailable",
            "Unverified: a current authoritative insurer "
            "hospital-network source is unavailable. Confirm the "
            "hospital and location with your insurer; no network "
            "verification is claimed.",
        )
    else:
        active = await reviews.active_rules(db, policy)
        if active is None:
            if turn.topic == "waiting_period" and not (
                inputs.coverage_start or member.details.get("coverage_start")
            ):
                result = calculations.need(
                    "coverage_start",
                    "What is this member's initial coverage start date for this policy?",
                )
                review = await reviews.request(db, policy)
            else:
                result = calculations.hold(
                    "The uploaded policy evidence needs independent review "
                    "before a factual answer can be released."
                )
        else:
            rules, evidence = active
            approvals.append((policy, datetime.fromisoformat(evidence["approval_expires_at"])))
            conflict = comparisons.conflicts(rules)
            if conflict:
                result = conflict
            elif turn.topic == "waiting_period":
                result = calculations.waiting(rules, member, inputs)
            elif turn.topic == "expense":
                result = calculations.expense(rules, member, inputs)
            elif turn.topic == "balance":
                result = calculations.balance(rules, member, inputs)
            elif turn.topic == "disclosures":
                result = conditions.disclosures(rules, member, inputs)
            elif turn.topic == "exclusions":
                result = conditions.exclusions(rules, member, inputs)
            elif turn.topic == "cis_compare":
                result = comparisons.cis(rules, documents)
            elif turn.topic == "employer_compare":
                if inputs.comparison_policy_id is None or inputs.comparison_policy_id == policy.id:
                    result = calculations.need(
                        "comparison_policy_id",
                        "Select the other uploaded personal or employer policy.",
                        "policy",
                    )
                else:
                    other = await store.owned(
                        db, policy.owner_id, inputs.comparison_policy_id, nowait=True
                    )
                    comparison_policy = other
                    other_active = await reviews.active_rules(db, other)
                    if not (policy.employer or other.employer):
                        result = calculations.hold(
                            "One selected document set must be identified as "
                            "employer-provided coverage."
                        )
                    elif other_active is None:
                        other_review = await reviews.request(db, other)
                        result = calculations.hold(
                            "The other policy's documents need independent review. "
                            "Open that policy or ask the reviewer to inspect its "
                            "evidence."
                        )
                        review = other_review
                    elif inputs.comparison_member_id is None:
                        result = calculations.need(
                            "comparison_member_id",
                            "Select the covered member in the other policy.",
                            "member",
                        )
                        result.missing[0]["policy_id"] = str(other.id)
                    else:
                        other_member = await member_for(db, other, inputs.comparison_member_id)
                        other_rules, other_evidence = other_active
                        approvals.append((other, datetime.fromisoformat(
                            other_evidence["approval_expires_at"])))
                        other_conflict = comparisons.conflicts(other_rules)
                        if other_conflict:
                            result = other_conflict
                            for ref in result.supporting:
                                ref.update(
                                    policy_id=str(other.id),
                                    last_verified=other_evidence["last_verified"],
                                )
                            review = await reviews.request(db, other)
                        elif (
                            rules.cover is None
                            or member.id not in rules.cover.member_ids
                            or other_rules.cover is None
                            or other_member.id not in other_rules.cover.member_ids
                        ):
                            result = calculations.hold(
                                "Each schedule must establish the explicitly selected "
                                "member's coverage before comparison."
                            )
                        else:
                            result = comparisons.employer(
                                rules,
                                other_rules,
                                policy.name,
                                other.name,
                                str(policy.id),
                                str(other.id),
                                evidence["last_verified"],
                                other_evidence["last_verified"],
                            )
            else:
                result = calculations.hold(
                    "This policy question needs a supported, applicable reviewed rule."
                )
    if result.status == "review_required" and review is None:
        review = await reviews.request(db, policy)
    report: dict[str, Any] = {"explanation": result.explanation, "claims": [], "calculations": []}
    if result.statements and evidence:
        for statement in result.statements:
            for reference in statement["references"]:
                reference.setdefault("policy_id", str(policy.id))
                reference.setdefault("last_verified", evidence["last_verified"])
        from app.graph.nodes.explanation_report import render_private_policy_report

        try:
            report = render_private_policy_report(result.statements, result.calculations)
            checked_documents = documents
            if turn.topic == "employer_compare" and inputs.comparison_policy_id:
                if comparison_policy is None:
                    raise ValueError("Comparison policy was not verified")
                checked_documents = [*documents, *await store.documents(db, comparison_policy)]
            if not approve_report(report, checked_documents):
                raise ValueError("Private report did not pass release checks")
        except (ValueError, KeyError):
            result = calculations.hold("This answer needs an evidence or compliance review.")
            review = await reviews.request(db, policy)
            report = {"explanation": result.explanation, "claims": [], "calculations": []}
    display_until = store.now() + timedelta(seconds=10)
    for approved_policy, expiry in approvals:
        display_until = min(display_until, expiry)
        if expiry <= store.now() and result.status == "answered":
            result = calculations.hold(
                "Evidence approval expired. Independent rechecking is required."
            )
            review = await reviews.request(db, approved_policy)
            report = {"explanation": result.explanation, "claims": [], "calculations": []}
    held = result.status != "answered"
    supporting: list[dict[str, Any]] = []
    if result.supporting and evidence:
        from app.graph.nodes.explanation_report import render_private_policy_report

        references = [
            {"policy_id": str(policy.id), "last_verified": evidence["last_verified"], **ref}
            for ref in result.supporting
        ]
        try:
            supporting = render_private_policy_report(
                [{"text": "Evidence awaiting applicability review.", "references": references}], []
            )["claims"][0]["sources"]
        except (ValueError, KeyError):
            supporting = []
    simulated = simulated or bool(turn.response.get("simulated", False))
    response = {
        "turn_id": str(turn.id),
        "policy_id": str(policy.id),
        "member_id": str(member.id),
        "question": turn.question,
        "status": result.status,
        "delivery_hold": held,
        "missing_inputs": result.missing,
        "review_reference": str(review.id) if review else None,
        "simulated": simulated,
        "supporting_clauses": supporting,
        **report,
    }
    response["display_until"] = display_until.isoformat()
    if held:
        response["claims"], response["calculations"] = [], []
    turn.response = {"status": result.status, "revision": policy.revision, "simulated": simulated}
    return response


async def question(
    db: AsyncSession, policy: CustomerPolicy, command: QuestionCommand, *, simulated: bool = False
) -> dict[str, Any]:
    await member_for(db, policy, command.member_id)
    if policy.product_kind == "life":
        if command.life_inputs is None or (command.topic is not None and
                command.topic != f"life_{command.life_inputs.topic}"):
            raise WorkflowError(422, "Supply matching life topic, member and assessment inputs.")
        if command.inputs.model_fields_set:
            raise WorkflowError(422, "Health calculation inputs cannot be used for a life policy.")
    elif command.life_inputs is not None or (command.topic or "").startswith("life_"):
        raise WorkflowError(422, "Life questions require a life policy.")
    fingerprint = store.digest({"command": json_value(command), "simulated": simulated})
    prior = await db.scalar(
        select(CustomerQuestionRequest).where(
            CustomerQuestionRequest.owner_id == policy.owner_id,
            CustomerQuestionRequest.request_key == command.request_key,
        )
    )
    if prior:
        if prior.request_digest != fingerprint:
            raise WorkflowError(409, "This question key was used for different details.")
        turn = await db.get(CustomerPolicyTurn, prior.turn_id)
        if turn is None or turn.policy_id != policy.id or turn.owner_id != policy.owner_id:
            raise WorkflowError(404, "This private conversation is unavailable.")
        return await evaluate(db, policy, turn, simulated=simulated)
    recent = await db.scalar(
        select(func.count())
        .select_from(CustomerQuestionRequest)
        .where(
            CustomerQuestionRequest.owner_id == policy.owner_id,
            CustomerQuestionRequest.created_at >= store.now() - timedelta(minutes=1),
        )
    )
    if recent and recent >= 40:
        raise WorkflowError(429, "Pause briefly before asking another private-policy question.")
    requests = await db.scalar(
        select(func.count())
        .select_from(CustomerQuestionRequest)
        .where(CustomerQuestionRequest.owner_id == policy.owner_id)
    )
    if requests and requests >= 5000:
        raise WorkflowError(429, "This account has reached its private-policy conversation limit.")
    count = await db.scalar(
        select(func.count())
        .select_from(CustomerPolicyTurn)
        .where(CustomerPolicyTurn.policy_id == policy.id)
    )
    if count and count >= 300:
        raise WorkflowError(429, "This policy has reached its conversation limit.")
    if command.turn_id:
        turn = await db.scalar(
            select(CustomerPolicyTurn)
            .where(
                CustomerPolicyTurn.id == command.turn_id,
                CustomerPolicyTurn.policy_id == policy.id,
                CustomerPolicyTurn.owner_id == policy.owner_id,
                CustomerPolicyTurn.member_id == command.member_id,
            )
            .with_for_update()
        )
        if turn is None:
            raise WorkflowError(404, "This private conversation is unavailable.")
        combined = {**turn.inputs, **command.inputs.model_dump(mode="json", exclude_unset=True)}
        date_match = re.search(r"\b\d{4}-\d{2}-\d{2}\b", command.question)
        if date_match and not combined.get("coverage_start"):
            combined["coverage_start"] = date_match[0]
        try:
            if policy.product_kind == "life":
                if command.life_inputs is None or turn.topic != f"life_{command.life_inputs.topic}":
                    raise WorkflowError(422, "Continue the same life topic.")
                turn.inputs = {"life_inputs": json_value(command.life_inputs)}
            else:
                turn.inputs = json_value(AnswerInputs.model_validate(combined))
        except ValueError as exc:
            raise WorkflowError(422, "Check the follow-up date and policy details.") from exc
    else:
        question_text = command.question.casefold()
        inferred = {}
        if "benefit" not in command.inputs.model_fields_set:
            for phrase, benefit in [
                ("maternity", "maternity"),
                ("initial wait", "initial"),
                ("cataract", "cataract"),
            ]:
                if phrase in question_text:
                    inferred["benefit"] = benefit
        turn = CustomerPolicyTurn(
            policy_id=policy.id,
            owner_id=policy.owner_id,
            member_id=command.member_id,
            request_key=command.request_key,
            request_digest=fingerprint,
            question=command.question.strip(),
            topic=(f"life_{command.life_inputs.topic}" if command.life_inputs is not None
                   else command.topic or topic_for(command.question)),
            inputs=({"life_inputs": json_value(command.life_inputs)}
                    if command.life_inputs is not None
                    else {**json_value(command.inputs), **inferred}),
        )
        db.add(turn)
        await db.flush()
    db.add(
        CustomerQuestionRequest(
            owner_id=policy.owner_id,
            request_key=command.request_key,
            turn_id=turn.id,
            request_digest=fingerprint,
        )
    )
    return await evaluate(db, policy, turn, simulated=simulated)
