from __future__ import annotations

import hashlib
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.policy_review_store import Reviewer, WorkflowError
from app.models.db.customer_policy import (
    CustomerMember,
    CustomerPolicy,
    CustomerPolicyReview,
    CustomerPolicyReviewEvent,
    CustomerPolicyTurn,
)
from app.models.db.policy_terms import PolicyTerms
from app.policy_assistant import store
from app.policy_assistant.contracts import Reference, ReviewCommand, ReviewedRules, json_value


async def request(db: AsyncSession, policy: CustomerPolicy) -> CustomerPolicyReview:
    row = await db.scalar(
        select(CustomerPolicyReview)
        .where(
            CustomerPolicyReview.policy_id == policy.id,
            CustomerPolicyReview.revision == policy.revision,
        )
        .with_for_update()
    )
    if row is None:
        row = CustomerPolicyReview(
            policy_id=policy.id, owner_id=policy.owner_id, revision=policy.revision
        )
        db.add(row)
        await db.flush()
    return row


async def assigned(
    db: AsyncSession, actor: Reviewer, reference: uuid.UUID, *, claim: bool = False
) -> tuple[CustomerPolicyReview, CustomerPolicy]:
    row = await db.get(CustomerPolicyReview, reference)
    if row is None:
        raise WorkflowError(404, "This private-policy review is unavailable.")
    if row.owner_id == actor.subject:
        raise WorkflowError(403, "Independent policy review is required.")
    policy = await store.owned(db, row.owner_id, row.policy_id)
    row = await db.scalar(
        select(CustomerPolicyReview)
        .where(CustomerPolicyReview.id == reference)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    assert row is not None
    if row.revision != policy.revision:
        raise WorkflowError(409, "The private document set changed. Review the current revision.")
    if claim and row.assigned_reviewer is None:
        row.assigned_reviewer, row.state = actor.subject, "assigned"
        await db.flush()
    if row.assigned_reviewer != actor.subject:
        raise WorkflowError(403, "Claim this review before accessing its private evidence.")
    return row, policy


async def details(db: AsyncSession, actor: Reviewer, reference: uuid.UUID) -> dict[str, Any]:
    row, policy = await assigned(db, actor, reference)
    documents = await store.documents(db, policy)
    members = list(
        await db.scalars(select(CustomerMember).where(CustomerMember.policy_id == policy.id))
    )
    turns = list(
        await db.scalars(
            select(CustomerPolicyTurn)
            .where(
                CustomerPolicyTurn.policy_id == policy.id,
                CustomerPolicyTurn.owner_id == policy.owner_id,
            )
            .order_by(CustomerPolicyTurn.created_at.desc())
            .limit(30)
        )
    )
    waits: list[dict[str, Any]] = []
    facts: list[dict[str, Any]] = []
    for document in documents:
        for candidate in document.candidates.get("waits", []):
            existing = next((wait for wait in waits if wait["period"] == candidate["period"]), None)
            if existing:
                existing["references"] += candidate["references"]
            else:
                waits.append(dict(candidate))
        facts += document.candidates.get("document_facts", [])
    return {
        "id": str(row.id),
        "policy_id": str(policy.id),
        "name": policy.name,
        "revision": policy.revision,
        "state": row.state,
        "members": [
            {"id": str(member.id), "name": member.name, "details": member.details}
            for member in members
        ],
        "questions": [
            {
                "id": str(turn.id),
                "question": turn.question,
                "topic": turn.topic,
                "member_id": str(turn.member_id),
                "inputs": turn.inputs,
                "status": turn.response.get("status"),
            }
            for turn in turns
        ],
        "documents": [
            {
                **store.document_view(document),
                "pages_text": document.pages,
                "download_url": (f"/api/backend/customer-policy-reviews/{row.id}/documents/"
                                 f"{document.id}/file"),
            }
            for document in documents
        ],
        "product_kind": policy.product_kind,
        "product_uin": policy.product_uin,
        "wording_version": policy.wording_version,
        "selected_option": policy.selected_option,
        "proposed_rules": {"waits": waits, "document_facts": facts},
        "proposed_life_rules": None if policy.product_kind != "life" else {
            "product_uin": policy.product_uin, "wording_version": policy.wording_version,
            "selected_option": policy.selected_option, "revision": policy.revision,
            "documents": [{"document_id": str(item.id), "kind": item.kind,
                           "sha256": item.sha256} for item in documents
                          if item.kind in {"wording", "schedule", "endorsement"}],
            "rules": [], "unresolved": ["Independent life rule extraction is required."],
        },
        "notice": "Candidates are not approval. Check all wording, schedule, CIS and endorsements.",
    }


def references(rules: ReviewedRules) -> list[Reference]:
    result = [ref for rule in rules.waits for ref in rule.references]
    result += [ref for rule in rules.continuity_credits for ref in rule.references]
    result += [ref for rule in rules.coverage_dates for ref in rule.references]
    result += [ref for rule in rules.exclusions for ref in rule.references]
    result += [fact.reference for fact in rules.document_facts]
    result += [ref for rule in rules.fact_resolutions for ref in rule.references]
    for group in (rules.expense, rules.cover, rules.disclosure_guidance):
        if group:
            result += group.references
    return result


async def validate_rules(db: AsyncSession, policy: CustomerPolicy, rules: ReviewedRules) -> str:
    documents = await store.documents(db, policy)
    if not {"wording", "schedule"} <= {item.kind for item in documents if item.state == "ready"}:
        raise WorkflowError(409, "Ready wording and schedule documents are required.")
    if any(document.state != "ready" for document in documents):
        raise WorkflowError(409, "Finish processing or remove failed documents before review.")
    if rules.unresolved:
        raise WorkflowError(409, "Resolve the documented uncertainties before approving rules.")
    if not rules.document_match_confirmed:
        raise WorkflowError(
            422,
            "Confirm product, wording version, schedule, members "
            "and all applicable endorsements match.",
        )
    indexed = {document.id: document for document in documents}
    refs = references(rules)
    if not refs:
        raise WorkflowError(422, "Source-linked policy facts are required.")
    for ref in refs:
        document = indexed.get(ref.document_id)
        if (
            document is None
            or hashlib.sha256(document.content).hexdigest() != document.sha256
            or ref.pdf_page > len(document.pages)
            or " ".join(ref.quote.split()) not in " ".join(document.pages[ref.pdf_page - 1].split())
        ):
            raise WorkflowError(
                422, "A reference does not match this policy's exact document page."
            )
    members = set(
        await db.scalars(
            select(CustomerMember.id).where(
                CustomerMember.policy_id == policy.id, CustomerMember.owner_id == policy.owner_id
            )
        )
    )
    used = {rule.member_id for rule in rules.waits if rule.member_id}
    used |= {rule.member_id for rule in rules.exclusions if rule.member_id}
    used |= {credit.member_id for credit in rules.continuity_credits}
    used |= {item.member_id for item in rules.coverage_dates if item.member_id}
    if rules.cover:
        used |= set(rules.cover.member_ids)
    if rules.expense:
        used |= set(rules.expense.member_ids)
    if not used <= members:
        raise WorkflowError(422, "Rules reference a member outside this private policy.")
    for ref_list in (
        *(credit.references for credit in rules.continuity_credits),
        *(cov_date.references for cov_date in rules.coverage_dates),
    ):
        if not any(
            indexed[ref.document_id].kind in {"schedule", "endorsement"}
            for ref in ref_list
        ):
            raise WorkflowError(
                422, "Personal continuity credit needs schedule or endorsement evidence."
            )
    if len({item.name for item in rules.fact_resolutions}) != len(rules.fact_resolutions):
        raise WorkflowError(422, "Each conflicting field needs one explicit resolution.")
    for resolution in rules.fact_resolutions:
        observations = [fact for fact in rules.document_facts if fact.name == resolution.name]
        supplied = {ref.document_id for ref in resolution.references}
        if (
            resolution.value not in {fact.value for fact in observations}
            or not {fact.reference.document_id for fact in observations} <= supplied
            or not any(
                indexed[fact.reference.document_id].kind in {"schedule", "endorsement"}
                and fact.value == resolution.value
                for fact in observations
            )
        ):
            raise WorkflowError(
                422,
                "A resolution must cite both sides and applicable "
                "schedule or endorsement authority.",
            )
    resolved: dict[str, str] = {item.name: item.value for item in rules.fact_resolutions}
    coherent: dict[str, str] = {}
    for fact in rules.document_facts:
        values = {item.value for item in rules.document_facts if item.name == fact.name}
        if len(values) == 1:
            coherent[fact.name] = fact.value
    coherent.update(resolved)
    expected: dict[str, str] = {}
    base_waits = [rule for rule in rules.waits if rule.benefit == "PED" and rule.condition is None]
    if base_waits:
        expected["base_ped_wait"] = f"{base_waits[0].period.count} {base_waits[0].period.unit}"
    if rules.cover:
        expected["sum_insured_paise"] = str(rules.cover.sum_insured_paise)
    if rules.expense:
        expected["copay_basis_points"] = str(rules.expense.copay_basis_points)
        if rules.expense.room_cap_per_day_paise is not None:
            expected["room_cap_paise"] = str(rules.expense.room_cap_per_day_paise)
    if any(name in coherent and coherent[name] != value for name, value in expected.items()):
        raise WorkflowError(
            422, "Calculation rules disagree with the reviewed document facts or their resolution."
        )
    if rules.cover and not any(
        indexed[ref.document_id].kind == "schedule" for ref in rules.cover.references
    ):
        raise WorkflowError(422, "Purchased cover and policy year need schedule evidence.")
    if rules.expense and not {"wording", "schedule"} <= {
        indexed[ref.document_id].kind for ref in rules.expense.references
    }:
        raise WorkflowError(422, "Expense rules need both wording and selected schedule evidence.")
    return store.digest(
        sorted((str(document.id), document.sha256, document.kind) for document in documents)
    )


async def decide(
    db: AsyncSession, actor: Reviewer, reference: uuid.UUID, command: ReviewCommand
) -> dict[str, Any]:
    row, policy = await assigned(db, actor, reference)
    fingerprint = store.digest(json_value(command))
    prior = await db.scalar(
        select(CustomerPolicyReviewEvent).where(
            CustomerPolicyReviewEvent.actor_id == actor.subject,
            CustomerPolicyReviewEvent.request_key == command.request_key,
        )
    )
    if prior:
        if prior.request_digest != fingerprint or prior.review_id != reference:
            raise WorkflowError(409, "This decision key was used for a different decision.")
        return {"review_id": str(row.id), "state": row.state}
    if command.revision != policy.revision:
        raise WorkflowError(409, "The document revision changed before this decision.")
    if command.action == "approve":
        if (
            (command.life_rules if policy.product_kind == "life" else command.rules) is None
            or command.expires_at is None
            or command.expires_at.tzinfo is None
            or not store.now() < command.expires_at <= store.now() + timedelta(days=30)
        ):
            raise WorkflowError(
                422, "Approval requires sourced rules and an expiry within 30 days."
            )
        if policy.product_kind == "life":
            from app.policy_assistant.life_review import validate_life_rules
            if command.life_rules is None or command.rules is not None:
                raise WorkflowError(422, "Supply life rules only for this policy.")
            document_set = await validate_life_rules(db, policy, command.life_rules)
            approved_rules = json_value(command.life_rules)
        else:
            if command.rules is None or command.life_rules is not None:
                raise WorkflowError(422, "Supply health rules only for this policy.")
            document_set = await validate_rules(db, policy, command.rules)
            approved_rules = json_value(command.rules)
        evidence = {
            "rules": approved_rules,
            "product_kind": policy.product_kind,
            "approved_at": store.now().isoformat(),
            "document_set": document_set,
            "revision": policy.revision,
            "review_id": str(row.id),
            "reviewer_id": str(actor.subject),
            "reviewer_issuer": actor.issuer,
            "approval_expires_at": command.expires_at.isoformat(),
            "last_verified": store.now().date().isoformat(),
        }
        version = store.digest(evidence)
        terms = await db.scalar(
            select(PolicyTerms).where(
                PolicyTerms.customer_policy_id == policy.id,
                PolicyTerms.record_kind == "customer_reviewed_v1",
                PolicyTerms.version_hash == version,
            )
        )
        if terms is None:
            terms = PolicyTerms(
                id=uuid.uuid4(),
                record_kind="customer_reviewed_v1",
                version_hash=version,
                customer_policy_id=policy.id,
                reviewed_facts_json=evidence,
            )
            db.add(terms)
            await db.flush()
        row.terms_id, row.expires_at, row.state = terms.id, command.expires_at, "approved"
    else:
        row.state, row.expires_at = "revoked", None
    db.add(
        CustomerPolicyReviewEvent(
            review_id=row.id,
            actor_id=actor.subject,
            request_key=command.request_key,
            action=command.action,
            request_digest=fingerprint,
            reason_digest=store.digest({"reason": command.reason}),
        )
    )
    await db.flush()
    return {"review_id": str(row.id), "state": row.state}


async def active_rules(
    db: AsyncSession, policy: CustomerPolicy
) -> tuple[ReviewedRules, dict[str, Any]] | None:
    row = await db.scalar(
        select(CustomerPolicyReview)
        .where(
            CustomerPolicyReview.policy_id == policy.id,
            CustomerPolicyReview.revision == policy.revision,
        )
        .with_for_update(read=True)
    )
    settings = get_settings()
    allowed = set(settings.policy_reviewer_subjects) - set(settings.auth_test_subjects)
    if (
        row is None
        or row.state != "approved"
        or row.terms_id is None
        or row.expires_at is None
        or store.aware(row.expires_at) <= store.now()
        or str(row.assigned_reviewer) not in allowed
        or row.assigned_reviewer == policy.owner_id
    ):
        return None
    terms = await db.scalar(
        select(PolicyTerms).where(
            PolicyTerms.id == row.terms_id,
            PolicyTerms.record_kind == "customer_reviewed_v1",
            PolicyTerms.customer_policy_id == policy.id,
        )
    )
    if terms is None or not terms.reviewed_facts_json:
        return None
    evidence = terms.reviewed_facts_json
    if terms.version_hash != store.digest(evidence) or evidence.get("revision") != policy.revision:
        return None
    try:
        if (evidence["reviewer_issuer"] != settings.auth_issuer.strip()
                or evidence["reviewer_id"] != str(row.assigned_reviewer)
                or evidence["review_id"] != str(row.id)
                or datetime.fromisoformat(evidence["approval_expires_at"])
                != store.aware(row.expires_at)):
            return None
        rules = ReviewedRules.model_validate(evidence["rules"])
        document_set = await validate_rules(db, policy, rules)
        if document_set != evidence["document_set"]:
            return None
        return rules, evidence
    except (ValueError, WorkflowError, KeyError):
        return None
