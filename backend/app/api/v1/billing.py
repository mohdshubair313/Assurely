"""Owner-scoped billing summary, test checkout, cancel, refund, and printable receipt API."""

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field

from app.core.config import get_settings
from app.core.security import require_authenticated_user_id
from app.db.session import AsyncSessionLocal
from app.voice.billing import BillingPortalService, TestBillingService
from app.voice.plans import PlanCode

router = APIRouter(prefix="/billing")
Owner = Annotated[uuid.UUID, Depends(require_authenticated_user_id)]


class CheckoutBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plan_code: PlanCode
    idempotency_key: uuid.UUID


class BillingActionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    idempotency_key: uuid.UUID
    reason: str | None = Field(default=None, max_length=240)


@router.get("/summary")
async def summary(owner: Owner) -> dict[str, Any]:
    return await BillingPortalService(AsyncSessionLocal, get_settings()).summary(owner)


@router.post("/checkout")
async def checkout(body: CheckoutBody, owner: Owner) -> dict[str, Any]:
    return await TestBillingService(AsyncSessionLocal, get_settings()).checkout(
        owner, body.idempotency_key, plan_code=body.plan_code
    )


@router.post("/subscriptions/{subscription_id}/cancel")
async def cancel_subscription(
    subscription_id: str, body: BillingActionBody, owner: Owner
) -> dict[str, Any]:
    return await BillingPortalService(AsyncSessionLocal, get_settings()).cancel(
        owner, subscription_id, body.idempotency_key, body.reason
    )


@router.post("/subscriptions/{subscription_id}/refund")
async def refund_subscription(
    subscription_id: str, body: BillingActionBody, owner: Owner
) -> dict[str, Any]:
    return await BillingPortalService(AsyncSessionLocal, get_settings()).refund(
        owner, subscription_id, body.idempotency_key, body.reason
    )


@router.get("/invoices/{invoice_id}/receipt")
async def invoice_receipt(invoice_id: uuid.UUID, owner: Owner) -> dict[str, Any]:
    return await BillingPortalService(AsyncSessionLocal, get_settings()).invoice_receipt(
        owner, invoice_id
    )
