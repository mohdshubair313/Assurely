"""Life review validation uses persisted identity and exact private document bytes."""
from __future__ import annotations

import hashlib
from datetime import date, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.policy_review_store import WorkflowError
from app.models.db.customer_policy import CustomerPolicy, CustomerPolicyReview
from app.models.db.policy_terms import PolicyTerms
from app.policy_assistant import store
from app.policy_assistant.life_contracts import (
    LifeDocumentBinding,
    LifeEvidenceContext,
    LifeReviewedRules,
)


async def validate_life_rules(
    db: AsyncSession, policy: CustomerPolicy, rules: LifeReviewedRules,
) -> str:
    documents = await store.documents(db, policy)
    if (policy.product_kind != "life" or rules.unresolved
            or rules.product_uin != policy.product_uin
            or rules.wording_version != policy.wording_version
            or rules.selected_option != policy.selected_option or rules.revision != policy.revision
            or any(document.state != "ready" for document in documents)):
        raise WorkflowError(422, "Resolve life product identity and document uncertainties.")
    actual = {item.id: item for item in documents}
    if set(actual) != {item.document_id for item in rules.documents}:
        raise WorkflowError(422, "Bind every applicable life document before approval.")
    for binding in rules.documents:
        document = actual[binding.document_id]
        if (document.kind != binding.kind or document.sha256 != binding.sha256
                or hashlib.sha256(document.content).hexdigest() != binding.sha256):
            raise WorkflowError(422, "Life document bytes do not match the reviewed binding.")
    for rule in rules.rules:
        for ref in rule.references:
            document = actual[ref.document_id]
            if (ref.pdf_page > len(document.pages)
                    or " ".join(ref.quote.split()) not in
                    " ".join(document.pages[ref.pdf_page - 1].split())):
                raise WorkflowError(422, "Life source wording does not match the exact page.")
    return store.digest(sorted((str(d.id), d.sha256, d.kind) for d in documents))


async def active_life_rules(
    db: AsyncSession, policy: CustomerPolicy, member_id: Any,
) -> tuple[LifeReviewedRules, LifeEvidenceContext, dict[str, Any]] | None:
    row = await db.scalar(select(CustomerPolicyReview).where(
        CustomerPolicyReview.policy_id == policy.id,
        CustomerPolicyReview.revision == policy.revision,
    ).with_for_update(read=True))
    settings = get_settings()
    allowed = set(settings.policy_reviewer_subjects) - set(settings.auth_test_subjects)
    if (row is None or row.state != "approved" or row.expires_at is None
            or store.aware(row.expires_at) <= store.now() or row.terms_id is None
            or str(row.assigned_reviewer) not in allowed
            or row.assigned_reviewer == policy.owner_id):
        return None
    if row.assigned_reviewer is None:
        return None
    terms = await db.scalar(select(PolicyTerms).where(
        PolicyTerms.id == row.terms_id, PolicyTerms.customer_policy_id == policy.id,
        PolicyTerms.record_kind == "customer_reviewed_v1",
    ))
    if terms is None or not terms.reviewed_facts_json:
        return None
    evidence = terms.reviewed_facts_json
    try:
        if (terms.version_hash != store.digest(evidence)
                or evidence["revision"] != policy.revision or evidence["product_kind"] != "life"
                or evidence["reviewer_issuer"] != settings.auth_issuer.strip()
                or evidence["reviewer_id"] != str(row.assigned_reviewer)
                or evidence["review_id"] != str(row.id)
                or datetime.fromisoformat(evidence["approval_expires_at"])
                != store.aware(row.expires_at)):
            return None
        rules = LifeReviewedRules.model_validate(evidence["rules"])
        if await validate_life_rules(db, policy, rules) != evidence["document_set"]:
            return None
        context = LifeEvidenceContext(
            owner_id=policy.owner_id, requester_id=policy.owner_id,
            reviewer_id=row.assigned_reviewer, member_id=member_id,
            product_uin=rules.product_uin, wording_version=rules.wording_version,
            selected_option=rules.selected_option, revision=policy.revision,
            documents=[LifeDocumentBinding.model_validate(item) for item in rules.documents],
            approved=True, exact_quotes_verified=True,
            approved_at=datetime.fromisoformat(evidence["approved_at"]),
            expires_at=store.aware(row.expires_at),
            last_verified=date.fromisoformat(evidence["last_verified"]),
        )
        return rules, context, evidence
    except (ValueError, KeyError, WorkflowError):
        return None
