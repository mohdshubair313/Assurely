from __future__ import annotations

import asyncio
import json
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, Any, TypeVar

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.consent import CONSENT_VERSION, LIFE_POLICY_CONSENT_VERSION
from app.core.security import require_authenticated_user_id
from app.db.policy_review_store import WorkflowError
from app.db.policy_rule_draft import _unique_object
from app.models.db.consent_record import ConsentRecord
from app.models.db.customer_policy import CustomerPolicy, CustomerPolicyTurn
from app.policy_assistant import store
from app.policy_assistant.contracts import (
    Command,
    MemberCommand,
    PolicyCommand,
    QuestionCommand,
    UploadCommand,
)
from app.policy_assistant.documents import process_pdf

router = APIRouter(prefix="/customer-policies")
Owner = Annotated[uuid.UUID, Depends(require_authenticated_user_id)]
CommandType = TypeVar("CommandType", bound=Command)
processing_slots = asyncio.Semaphore(2)
PROCESSING_QUEUE_SECONDS = 3.0


@asynccontextmanager
async def processing_slot() -> AsyncIterator[None]:
    try:
        await asyncio.wait_for(processing_slots.acquire(), timeout=PROCESSING_QUEUE_SECONDS)
    except TimeoutError as exc:
        raise HTTPException(
            429, "Document processing is busy. Retry shortly.", headers={"Retry-After": "3"}
        ) from exc
    try:
        yield
    finally:
        processing_slots.release()


def session_factory() -> Any:
    from app.db.session import AsyncSessionLocal

    return AsyncSessionLocal


async def database() -> AsyncIterator[AsyncSession]:
    try:
        async with session_factory()() as db, db.begin():
            yield db
    except WorkflowError as exc:
        raise HTTPException(exc.status, str(exc)) from exc
    except IntegrityError as exc:
        raise HTTPException(
            409, "The request changed concurrently. Refresh before retrying."
        ) from exc
    except SQLAlchemyError as exc:
        if getattr(getattr(exc, "orig", None), "sqlstate", None) == "55P03":
            raise HTTPException(
                409, "Another policy is being updated. Retry this comparison."
            ) from exc
        raise HTTPException(
            503, "Private policy storage is unavailable. Migration review may be required."
        ) from exc


Database = Annotated[AsyncSession, Depends(database, scope="function")]


async def command(request: Request, model: type[CommandType], limit: int = 65_536) -> CommandType:
    async def read() -> bytes:
        body = bytearray()
        async for part in request.stream():
            body.extend(part)
            if len(body) > limit:
                raise HTTPException(413, "This private-policy request is too large.")
        return bytes(body)

    try:
        raw = await asyncio.wait_for(read(), timeout=10)
        value = json.loads(raw, object_pairs_hook=_unique_object)
        return model.model_validate(value)
    except TimeoutError as exc:
        raise HTTPException(408, "Upload timed out. Retry this file.") from exc
    except (ValueError, ValidationError) as exc:
        raise HTTPException(422, "Check the private-policy details and retry.") from exc


@router.get("")
async def list_policies(owner: Owner, db: Database) -> dict[str, Any]:
    receipts = list(await db.scalars(select(ConsentRecord).where(
        ConsentRecord.user_id == owner, ConsentRecord.revoked_at.is_(None)
    ).with_for_update(read=True)))
    allowed = [kind for kind, scope, version in (
        ("health", "process_comparison", CONSENT_VERSION),
        ("life", "process_life_policy", LIFE_POLICY_CONSENT_VERSION),
    ) if any(row.scope == scope and row.purpose_version == version for row in receipts)]
    if not allowed:
        raise WorkflowError(403, "Allow the current policy-processing purpose before continuing.")
    policies = await db.scalars(
        select(CustomerPolicy)
        .where(
            CustomerPolicy.owner_id == owner,
            CustomerPolicy.archived.is_(False),
            CustomerPolicy.product_kind.in_(allowed),
        )
        .order_by(CustomerPolicy.created_at.desc())
        .limit(30)
    )
    return {"policies": [await store.policy_view(db, policy) for policy in policies]}


@router.post("", status_code=201)
async def create_policy(request: Request, owner: Owner, db: Database) -> dict[str, Any]:
    return await store.create(db, owner, await command(request, PolicyCommand))


@router.get("/{policy_id}")
async def get_policy(policy_id: uuid.UUID, owner: Owner, db: Database) -> dict[str, Any]:
    return await store.policy_view(db, await store.owned(db, owner, policy_id))


@router.delete("/{policy_id}")
async def delete_policy(policy_id: uuid.UUID, owner: Owner, db: Database) -> dict[str, Any]:
    return await store.archive(db, await store.owned(db, owner, policy_id, processing=False))


@router.post("/{policy_id}/documents", status_code=201)
async def upload_document(
    policy_id: uuid.UUID, request: Request, owner: Owner, db: Database
) -> dict[str, Any]:
    policy = await store.owned(db, owner, policy_id)
    return await store.upload(db, policy, await command(request, UploadCommand, 5_600_000))


@router.delete("/{policy_id}/documents/{document_id}")
async def delete_document(
    policy_id: uuid.UUID, document_id: uuid.UUID, owner: Owner, db: Database
) -> dict[str, Any]:
    policy = await store.owned(db, owner, policy_id, processing=False)
    document = await store.get_document(db, policy, document_id)
    document.state, document.content, document.filename = "deleted", b"", "deleted.pdf"
    document.pages, document.candidates = [], {}
    policy.revision += 1
    return {"deleted": True}


@router.post("/{policy_id}/documents/{document_id}/process")
async def process_document(
    policy_id: uuid.UUID, document_id: uuid.UUID, owner: Owner
) -> dict[str, Any]:
    async with processing_slot():
        try:
            async with session_factory()() as db, db.begin():
                policy = await store.owned(db, owner, policy_id)
                view, content, attempt = await store.prepare_processing(db, policy, document_id)
            if content is None:
                return view
            from app.policy_assistant.pdf_runtime import process_pdf_async

            result = await process_pdf_async(content, local_processor=process_pdf)
            async with session_factory()() as db, db.begin():
                policy = await store.owned(db, owner, policy_id)
                return await store.finish_processing(db, policy, document_id, attempt, result)
        except WorkflowError as exc:
            raise HTTPException(exc.status, str(exc)) from exc
        except SQLAlchemyError as exc:
            raise HTTPException(503, "Private document processing is unavailable.") from exc


def pdf_response(content: bytes) -> Response:
    return Response(
        content,
        media_type="application/pdf",
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": 'inline; filename="private-policy.pdf"',
            "Content-Security-Policy": "default-src 'none'; sandbox",
        },
    )


@router.get("/{policy_id}/documents/{document_id}/file")
async def download_document(
    policy_id: uuid.UUID, document_id: uuid.UUID, owner: Owner, db: Database
) -> Response:
    policy = await store.owned(db, owner, policy_id)
    document = await store.get_document(db, policy, document_id)
    if document.state != "ready":
        raise HTTPException(409, "This document has not completed safe processing.")
    return pdf_response(store.safe_pdf_content(document))


@router.post("/{policy_id}/members", status_code=201)
async def create_member(
    policy_id: uuid.UUID, request: Request, owner: Owner, db: Database
) -> dict[str, Any]:
    policy = await store.owned(db, owner, policy_id)
    return await store.add_member(db, policy, await command(request, MemberCommand))


@router.post("/{policy_id}/questions")
async def ask_question(
    policy_id: uuid.UUID, request: Request, owner: Owner, db: Database
) -> dict[str, Any]:
    from app.core.config import get_settings
    from app.policy_assistant.answers import question
    from app.voice.billing import enforce_policy_question_quota

    policy = await store.owned(db, owner, policy_id)
    await enforce_policy_question_quota(db, owner, get_settings())
    selected = await command(request, QuestionCommand)
    if policy.product_kind == "life":
        from app.policy_assistant.life_graph import run_life_question

        # Release the request's row lock before the graph opens its own transactions.
        await db.commit()
        return await run_life_question(owner, policy_id, selected)
    return await question(db, policy, selected)


@router.post("/{policy_id}/voice-simulation")
async def simulated_voice(
    policy_id: uuid.UUID, request: Request, owner: Owner, db: Database
) -> dict[str, Any]:
    from app.policy_assistant.answers import question

    policy = await store.owned(db, owner, policy_id)
    return await question(db, policy, await command(request, QuestionCommand), simulated=True)


@router.get("/{policy_id}/questions")
async def conversation(policy_id: uuid.UUID, owner: Owner, db: Database) -> dict[str, Any]:
    from app.policy_assistant.answers import evaluate

    policy = await store.owned(db, owner, policy_id)
    turns = list(
        await db.scalars(
            select(CustomerPolicyTurn)
            .where(
                CustomerPolicyTurn.policy_id == policy.id,
                CustomerPolicyTurn.owner_id == owner,
            )
            .order_by(CustomerPolicyTurn.created_at.desc())
            .limit(30)
        )
    )
    return {"answers": [await evaluate(db, policy, turn) for turn in reversed(turns)]}


@router.get("/{policy_id}/questions/{turn_id}")
async def read_answer(
    policy_id: uuid.UUID, turn_id: uuid.UUID, owner: Owner, db: Database
) -> dict[str, Any]:
    from app.policy_assistant.answers import evaluate

    policy = await store.owned(db, owner, policy_id)
    turn = await db.scalar(
        select(CustomerPolicyTurn).where(
            CustomerPolicyTurn.id == turn_id,
            CustomerPolicyTurn.policy_id == policy_id,
            CustomerPolicyTurn.owner_id == owner,
        )
    )
    if turn is None:
        raise HTTPException(404, "This private conversation is unavailable.")
    return await evaluate(db, policy, turn)


@router.get("/{policy_id}/learning")
async def policy_learning(
    policy_id: uuid.UUID, member_id: uuid.UUID, owner: Owner, db: Database,
) -> dict[str, Any]:
    from app.policy_assistant.learning import view

    return await view(db, await store.owned(db, owner, policy_id), member_id)


@router.post("/{policy_id}/learning")
async def update_policy_learning(
    policy_id: uuid.UUID, request: Request, owner: Owner, db: Database,
) -> dict[str, Any]:
    from app.policy_assistant.learning import LearningCommand, update

    policy = await store.owned(db, owner, policy_id)
    return await update(db, policy, await command(request, LearningCommand))
