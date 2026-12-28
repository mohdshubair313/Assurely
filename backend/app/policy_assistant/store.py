from __future__ import annotations

import base64
import binascii
import hashlib
import json
import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.consent import CONSENT_VERSION, LIFE_POLICY_CONSENT_VERSION
from app.db.policy_review_store import WorkflowError
from app.models.db.consent_record import ConsentRecord
from app.models.db.customer_policy import (
    CustomerDocument,
    CustomerMember,
    CustomerPolicy,
    CustomerPolicyReview,
    CustomerPolicyTurn,
)
from app.models.db.policy_terms import PolicyTerms
from app.models.db.user import User
from app.policy_assistant.contracts import (
    DOCUMENT_CONSENT_VERSION,
    LIFE_DOCUMENT_CONSENT_VERSION,
    MAX_PDF_BYTES,
    MemberCommand,
    PolicyCommand,
    UploadCommand,
    json_value,
)
from app.policy_assistant.documents import FAILURES, candidates


def now() -> datetime:
    return datetime.now(UTC)


def aware(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


def digest(value: Any) -> str:
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
    ).hexdigest()


async def consent(db: AsyncSession, owner: uuid.UUID, product_kind: str = "health") -> None:
    scope = "process_life_policy" if product_kind == "life" else "process_comparison"
    version = LIFE_POLICY_CONSENT_VERSION if product_kind == "life" else CONSENT_VERSION
    receipt = await db.scalar(
        select(ConsentRecord)
        .where(
            ConsentRecord.user_id == owner,
            ConsentRecord.scope == scope,
            ConsentRecord.purpose_version == version,
            ConsentRecord.revoked_at.is_(None),
        )
        .with_for_update(read=True)
    )
    if receipt is None:
        raise WorkflowError(
            403, f"Allow current {product_kind}-policy processing before using private documents."
        )


async def owned(
    db: AsyncSession,
    owner: uuid.UUID,
    policy_id: uuid.UUID,
    *,
    processing: bool = True,
    nowait: bool = False,
) -> CustomerPolicy:
    policy = await db.scalar(
        select(CustomerPolicy)
        .where(
            CustomerPolicy.id == policy_id,
            CustomerPolicy.owner_id == owner,
            CustomerPolicy.archived.is_(False),
        )
        .with_for_update(nowait=nowait)
    )
    if policy is None:
        raise WorkflowError(404, "This private policy is unavailable.")
    if processing:
        await consent(db, owner, policy.product_kind)
    expected = LIFE_DOCUMENT_CONSENT_VERSION if policy.product_kind == "life" else (
        DOCUMENT_CONSENT_VERSION
    )
    if policy.consent_version != expected:
        raise WorkflowError(403, "Read and accept the current private-document purpose.")
    return policy


async def documents(db: AsyncSession, policy: CustomerPolicy) -> list[CustomerDocument]:
    return list(
        await db.scalars(
            select(CustomerDocument)
            .where(
                CustomerDocument.policy_id == policy.id,
                CustomerDocument.owner_id == policy.owner_id,
                CustomerDocument.state != "deleted",
            )
            .order_by(CustomerDocument.created_at, CustomerDocument.id)
        )
    )


def document_view(document: CustomerDocument) -> dict[str, Any]:
    return {
        "id": str(document.id),
        "kind": document.kind,
        "filename": document.filename,
        "state": document.state,
        "pages": len(document.pages),
        "attempts": document.attempts,
        "next_action": FAILURES.get(document.failure or "", ""),
        "download_url": (f"/api/backend/customer-policies/{document.policy_id}/documents/"
                         f"{document.id}/file"),
    }


async def policy_view(db: AsyncSession, policy: CustomerPolicy) -> dict[str, Any]:
    members = list(
        await db.scalars(
            select(CustomerMember)
            .where(
                CustomerMember.policy_id == policy.id,
                CustomerMember.owner_id == policy.owner_id,
            )
            .order_by(CustomerMember.name, CustomerMember.id)
        )
    )
    review = await db.scalar(
        select(CustomerPolicyReview).where(
            CustomerPolicyReview.policy_id == policy.id,
            CustomerPolicyReview.revision == policy.revision,
        )
    )
    return {
        "id": str(policy.id),
        "name": policy.name,
        "employer": policy.employer,
        "product_kind": policy.product_kind,
        "product_uin": policy.product_uin,
        "wording_version": policy.wording_version,
        "selected_option": policy.selected_option,
        "revision": policy.revision,
        "documents": await document_metadata(db, policy),
        "members": [
            {"id": str(member.id), "name": member.name, "details": member.details}
            for member in members
        ],
        "review": None if review is None else {"id": str(review.id), "state": review.state},
    }


async def document_metadata(db: AsyncSession, policy: CustomerPolicy) -> list[dict[str, Any]]:
    rows = await db.execute(select(
        CustomerDocument.id, CustomerDocument.kind, CustomerDocument.filename,
        CustomerDocument.state, CustomerDocument.attempts, CustomerDocument.failure,
        func.json_array_length(CustomerDocument.pages).label("page_count"),
    ).where(CustomerDocument.policy_id == policy.id,
            CustomerDocument.owner_id == policy.owner_id, CustomerDocument.state != "deleted")
      .order_by(CustomerDocument.created_at, CustomerDocument.id))
    return [{"id": str(row.id), "kind": row.kind, "filename": row.filename,
             "state": row.state, "pages": row.page_count, "attempts": row.attempts,
             "next_action": FAILURES.get(row.failure or "", ""),
             "download_url": (f"/api/backend/customer-policies/{policy.id}/documents/"
                              f"{row.id}/file")} for row in rows]


async def create(db: AsyncSession, owner: uuid.UUID, command: PolicyCommand) -> dict[str, Any]:
    await consent(db, owner, command.product_kind)
    await db.scalar(select(User.id).where(User.id == owner).with_for_update())
    prior = await db.scalar(
        select(CustomerPolicy).where(
            CustomerPolicy.owner_id == owner,
            CustomerPolicy.request_key == command.request_key,
        )
    )
    if prior:
        if (
            prior.archived
            or prior.name != command.name.strip()
            or prior.employer != command.employer
            or prior.product_kind != command.product_kind
            or prior.product_uin != command.product_uin
            or prior.wording_version != command.wording_version
            or prior.selected_option != command.selected_option
        ):
            raise WorkflowError(409, "This creation key was used for different details.")
        return await policy_view(db, prior)
    count = await db.scalar(
        select(func.count())
        .select_from(CustomerPolicy)
        .where(CustomerPolicy.owner_id == owner, CustomerPolicy.archived.is_(False))
    )
    if count and count >= 30:
        raise WorkflowError(429, "Archive an unused private policy before creating another.")
    policy = CustomerPolicy(
        owner_id=owner,
        request_key=command.request_key,
        name=command.name.strip(),
        employer=command.employer,
        product_kind=command.product_kind,
        product_uin=command.product_uin,
        wording_version=command.wording_version,
        selected_option=command.selected_option,
        consent_version=command.document_consent_version,
    )
    db.add(policy)
    await db.flush()
    return await policy_view(db, policy)


async def upload(
    db: AsyncSession, policy: CustomerPolicy, command: UploadCommand
) -> dict[str, Any]:
    try:
        content = base64.b64decode(command.content_base64, validate=True)
    except (ValueError, binascii.Error) as exc:
        raise WorkflowError(422, "Choose a valid PDF.") from exc
    if not content or len(content) > MAX_PDF_BYTES:
        raise WorkflowError(413, "Choose a PDF no larger than 4 MiB.")
    content_hash = hashlib.sha256(content).hexdigest()
    prior = await db.scalar(
        select(CustomerDocument).where(
            CustomerDocument.owner_id == policy.owner_id,
            CustomerDocument.request_key == command.request_key,
        )
    )
    if prior:
        if (
            prior.policy_id != policy.id
            or prior.sha256 != content_hash
            or prior.kind != command.kind
            or prior.state == "deleted"
        ):
            raise WorkflowError(409, "This upload key was used for a different file.")
        return document_view(prior)
    existing = await documents(db, policy)
    duplicate = next(
        (item for item in existing if item.sha256 == content_hash and item.kind == command.kind),
        None,
    )
    if duplicate:
        return document_view(duplicate)
    if (
        len(existing) >= 20
        or sum(len(item.content) for item in existing) + len(content) > 32 * 1024**2
    ):
        raise WorkflowError(413, "Remove an unused document before adding another.")
    filename = re.sub(r"[^\w .()-]", "_", command.filename).strip()[:120] or "policy.pdf"
    document = CustomerDocument(
        policy_id=policy.id,
        owner_id=policy.owner_id,
        request_key=command.request_key,
        kind=command.kind,
        filename=filename,
        sha256=content_hash,
        content=content,
    )
    db.add(document)
    policy.revision += 1
    await db.flush()
    return document_view(document)


async def get_document(
    db: AsyncSession, policy: CustomerPolicy, document_id: uuid.UUID
) -> CustomerDocument:
    document = await db.scalar(
        select(CustomerDocument)
        .where(
            CustomerDocument.id == document_id,
            CustomerDocument.policy_id == policy.id,
            CustomerDocument.owner_id == policy.owner_id,
            CustomerDocument.state != "deleted",
        )
        .with_for_update()
    )
    if document is None:
        raise WorkflowError(404, "This private document is unavailable.")
    return document


def safe_pdf_content(document: CustomerDocument) -> bytes:
    if document.state != "ready" or hashlib.sha256(document.content).hexdigest() != document.sha256:
        raise WorkflowError(
            409,
            "This document needs successful, integrity-checked processing before it can be opened.",
        )
    return document.content


async def prepare_processing(
    db: AsyncSession, policy: CustomerPolicy, document_id: uuid.UUID
) -> tuple[dict[str, Any], bytes | None, int]:
    document = await get_document(db, policy, document_id)
    active = (
        document.state == "processing"
        and document.processing_started_at is not None
        and aware(document.processing_started_at) > now() - timedelta(seconds=60)
    )
    if document.state == "ready" or active:
        return document_view(document), None, document.attempts
    if document.attempts >= 3:
        raise WorkflowError(409, "Upload a corrected PDF after three processing attempts.")
    document.state = "processing"
    document.processing_started_at = now()
    document.attempts += 1
    await db.flush()
    return document_view(document), document.content, document.attempts


async def finish_processing(
    db: AsyncSession,
    policy: CustomerPolicy,
    document_id: uuid.UUID,
    attempt: int,
    result: dict[str, Any],
) -> dict[str, Any]:
    document = await get_document(db, policy, document_id)
    if document.state == "processing" and document.attempts == attempt:
        document.state, document.failure = result["state"], result["failure"]
        document.pages = result["pages"]
        document.candidates = candidates(str(document.id), document.pages)
    await db.flush()
    return document_view(document)


async def add_member(
    db: AsyncSession, policy: CustomerPolicy, command: MemberCommand
) -> dict[str, Any]:
    data = json_value(command)
    data.pop("request_key")
    prior = await db.scalar(
        select(CustomerMember).where(
            CustomerMember.owner_id == policy.owner_id,
            CustomerMember.request_key == command.request_key,
        )
    )
    if prior:
        if prior.policy_id != policy.id or prior.details != data:
            raise WorkflowError(409, "This member key was used for different details.")
        return {"id": str(prior.id), "name": prior.name, "details": prior.details}
    count = await db.scalar(
        select(func.count())
        .select_from(CustomerMember)
        .where(CustomerMember.policy_id == policy.id)
    )
    if count and count >= 30:
        raise WorkflowError(422, "This policy already has 30 members.")
    member = CustomerMember(
        policy_id=policy.id,
        owner_id=policy.owner_id,
        request_key=command.request_key,
        name=command.name.strip(),
        details=data,
    )
    db.add(member)
    policy.revision += 1
    await db.flush()
    return {"id": str(member.id), "name": member.name, "details": member.details}


async def archive(db: AsyncSession, policy: CustomerPolicy) -> dict[str, bool]:
    from sqlalchemy import delete

    from app.models.db.policy_learning import PolicyLearningEvent

    await db.execute(delete(PolicyLearningEvent).where(
        PolicyLearningEvent.policy_id == policy.id,
        PolicyLearningEvent.owner_id == policy.owner_id,
    ))
    policy.archived, policy.name = True, "Deleted policy"
    for document in await documents(db, policy):
        document.state, document.content = "deleted", b""
        document.pages, document.candidates, document.filename = [], {}, "deleted.pdf"
    for member_row in await db.scalars(
        select(CustomerMember).where(CustomerMember.policy_id == policy.id)
    ):
        member_row.name, member_row.details = "Deleted member", {}
    for turn_row in await db.scalars(
        select(CustomerPolicyTurn).where(CustomerPolicyTurn.policy_id == policy.id)
    ):
        turn_row.question, turn_row.inputs, turn_row.response = "Deleted question", {}, {}
    for terms in await db.scalars(
        select(PolicyTerms).where(PolicyTerms.customer_policy_id == policy.id)
    ):
        terms.reviewed_facts_json = {}
    return {"deleted": True}
