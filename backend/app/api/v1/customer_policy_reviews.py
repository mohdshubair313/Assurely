from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import select

from app.api.v1.customer_policies import Database, command, pdf_response
from app.core.policy_review_auth import require_policy_reviewer
from app.db.policy_review_store import Reviewer
from app.models.db.customer_policy import CustomerPolicyReview
from app.policy_assistant import reviews, store
from app.policy_assistant.contracts import ReviewCommand

router = APIRouter(prefix="/customer-policy-reviews")
Actor = Annotated[Reviewer, Depends(require_policy_reviewer)]


@router.get("")
async def queue(actor: Actor, db: Database) -> dict[str, Any]:
    rows = await db.scalars(
        select(CustomerPolicyReview)
        .where(
            CustomerPolicyReview.owner_id != actor.subject,
            CustomerPolicyReview.state.in_(["pending", "assigned", "approved", "revoked"]),
        )
        .order_by(CustomerPolicyReview.created_at.desc())
        .limit(50)
    )
    return {
        "reviews": [
            {
                "id": str(row.id),
                "policy_id": str(row.policy_id),
                "revision": row.revision,
                "state": row.state,
            }
            for row in rows
            if row.assigned_reviewer in {None, actor.subject}
        ]
    }


@router.post("/{reference}/claim")
async def claim(reference: uuid.UUID, actor: Actor, db: Database) -> dict[str, Any]:
    await reviews.assigned(db, actor, reference, claim=True)
    return await reviews.details(db, actor, reference)


@router.get("/{reference}")
async def detail(reference: uuid.UUID, actor: Actor, db: Database) -> dict[str, Any]:
    return await reviews.details(db, actor, reference)


@router.post("/{reference}/decision")
async def decision(
    reference: uuid.UUID, request: Request, actor: Actor, db: Database
) -> dict[str, Any]:
    return await reviews.decide(db, actor, reference, await command(request, ReviewCommand))


@router.get("/{reference}/documents/{document_id}/file")
async def download(
    reference: uuid.UUID, document_id: uuid.UUID, actor: Actor, db: Database
) -> Response:
    _, policy = await reviews.assigned(db, actor, reference)
    document = await store.get_document(db, policy, document_id)
    if document.state != "ready":
        from app.db.policy_review_store import WorkflowError

        raise WorkflowError(409, "Finish document processing before opening this PDF.")
    return pdf_response(store.safe_pdf_content(document))
