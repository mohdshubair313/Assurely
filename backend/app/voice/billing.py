"""Subscription checkout, webhook reconciliation, cancel, refund, and invoice receipts.

Test mode (rzp_test_*) is gated behind VOICE_BILLING_TEST_ENABLED and staging/development.
Live mode (rzp_live_*) stays strictly disabled unless BILLING_LIVE_ENABLED=true and full
live merchant credentials are supplied by the operator.
"""

import hashlib
import hmac
import json
import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from fastapi import HTTPException
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.models.db.customer_policy import CustomerPolicy, CustomerPolicyTurn
from app.models.db.voice_lifecycle import (
    BillingActionReceipt,
    VoiceBillingReceipt,
    VoiceFundingPeriod,
    VoiceInvoice,
    VoiceSubscription,
)
from app.voice.events import _pairs
from app.voice.plans import (
    PAID_PLAN_CODES,
    PLANS,
    PlanCode,
    PlanSpec,
    compute_tax_split,
    evaluate_refund_eligibility,
    format_invoice_number,
    get_plan,
    resolve_test_plan_id,
    serialize_plan,
)
from app.voice.service import VoiceSessionService

_SUB_RE = re.compile(r"sub_[A-Za-z0-9]{1,100}")
_PAY_RE = re.compile(r"pay_[A-Za-z0-9]{1,100}")
_PLAN_RE = re.compile(r"plan_[A-Za-z0-9]{1,100}")


def test_gate(settings: Settings) -> None:
    any_plan = (
        settings.voice_test_plan_id
        or settings.voice_test_starter_plan_id
        or settings.voice_test_pro_plan_id
    )
    if (
        not settings.voice_billing_test_enabled
        or settings.environment not in ("development", "staging")
        or not settings.razorpay_test_key_id.startswith("rzp_test_")
        or not settings.razorpay_test_key_secret.get_secret_value()
        or not _PLAN_RE.fullmatch(any_plan)
        or (
            not settings.voice_test_starter_plan_id
            and not settings.voice_test_pro_plan_id
            and settings.voice_test_plan_seconds < 1
        )
    ):
        raise HTTPException(503, "Subscription test mode is unavailable.")


def live_gate(settings: Settings) -> None:
    """Strict production gate — disabled until live merchant & tax sign-off."""
    if (
        not settings.billing_live_enabled
        or settings.environment != "production"
        or not settings.razorpay_live_key_id.startswith("rzp_live_")
        or not settings.razorpay_live_key_secret.get_secret_value()
        or len(settings.razorpay_live_webhook_secret.get_secret_value()) < 32
        or not _PLAN_RE.fullmatch(settings.voice_live_starter_plan_id)
        or not _PLAN_RE.fullmatch(settings.voice_live_pro_plan_id)
    ):
        raise HTTPException(503, "Live billing is not configured yet.")


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


async def _has_table(db: AsyncSession, name: str) -> bool:
    dialect = db.bind.dialect.name if db.bind is not None else ""
    if dialect == "postgresql":
        return bool(await db.scalar(text(f"SELECT to_regclass('{name}') IS NOT NULL")))
    result = await db.scalar(
        text("SELECT name FROM sqlite_master WHERE type='table' AND name=:n"), {"n": name}
    )
    return result is not None


async def _next_invoice_number(db: AsyncSession, issued_at: datetime, *, test_mode: bool) -> str:
    dialect = db.bind.dialect.name if db.bind is not None else ""
    if dialect == "postgresql":
        lock_key = "voice_invoice_seq:test" if test_mode else "voice_invoice_seq:live"
        await db.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": lock_key},
        )
    count = int(
        await db.scalar(
            select(func.count())
            .select_from(VoiceInvoice)
            .where(VoiceInvoice.test_mode == test_mode)
        )
        or 0
    )
    return format_invoice_number(count + 1, issued_at, test_mode=test_mode)


def _infer_plan_code(subscription: VoiceSubscription, settings: Settings) -> PlanCode:
    if subscription.plan_code in PLANS:
        return subscription.plan_code
    if subscription.plan_id == settings.voice_test_pro_plan_id and settings.voice_test_pro_plan_id:
        return "family_pro"
    if subscription.plan_id == settings.voice_live_pro_plan_id and settings.voice_live_pro_plan_id:
        return "family_pro"
    return "voice_starter"


class TestBillingService(VoiceSessionService):
    __test__ = False

    def _resolve_checkout_plan(self, plan_code: PlanCode | None) -> tuple[str, int, PlanSpec]:
        if plan_code is None:
            plan_id = self.settings.voice_test_plan_id
            seconds = self.settings.voice_test_plan_seconds
            if not _PLAN_RE.fullmatch(plan_id) or seconds < 1:
                raise HTTPException(503, "Subscription test mode is unavailable.")
            spec = PLANS["family_pro"] if seconds >= 1500 else PLANS["voice_starter"]
            return plan_id, seconds, spec
        if plan_code not in PAID_PLAN_CODES:
            raise HTTPException(422, "Select a valid paid plan.")
        spec = get_plan(plan_code)
        plan_id = resolve_test_plan_id(self.settings, plan_code)
        if not _PLAN_RE.fullmatch(plan_id):
            raise HTTPException(
                503, f"Razorpay test plan ID is not configured for {spec.name}."
            )
        return plan_id, spec.voice_seconds_per_period, spec

    async def checkout(
        self,
        owner: uuid.UUID,
        key: uuid.UUID,
        client: httpx.AsyncClient | None = None,
        *,
        plan_code: PlanCode | None = None,
    ) -> dict[str, Any]:
        test_gate(self.settings)
        if not self.test_access(owner):
            raise HTTPException(403, "Subscription testing is limited to development identities.")
        plan_id, included_seconds, spec = self._resolve_checkout_plan(plan_code)
        async with self.factory() as db:
            await self._ensure(db, owner, await self.now(db))
            await self.lock_entitlement(db, owner)
            prior = await db.scalar(
                select(VoiceSubscription)
                .where(VoiceSubscription.user_id == owner, VoiceSubscription.request_key == key)
                .with_for_update()
            )
            if prior:
                if prior.plan_id != plan_id or prior.included_seconds != included_seconds:
                    raise HTTPException(409, "Request key belongs to different plan inputs.")
                if not prior.external_id:
                    raise HTTPException(
                        409,
                        "Checkout is pending reconciliation; retain the same request key.",
                    )
                return {
                    "subscription_id": prior.external_id,
                    "key_id": self.settings.razorpay_test_key_id,
                    "plan_code": spec.code,
                    "amount_minor": spec.amount_minor,
                    "currency": spec.currency,
                    "test_mode": True,
                }
            pending = await db.scalar(
                select(VoiceSubscription.id).where(
                    VoiceSubscription.user_id == owner,
                    VoiceSubscription.status.in_(("creating", "created", "active")),
                )
            )
            if pending:
                raise HTTPException(409, "An existing subscription requires reconciliation.")
            local_id = "pending_" + uuid.uuid4().hex
            db.add(
                VoiceSubscription(
                    id=local_id,
                    user_id=owner,
                    request_key=key,
                    plan_id=plan_id,
                    included_seconds=included_seconds,
                    status="creating",
                    plan_code=spec.code,
                    currency=spec.currency,
                    amount_minor=spec.amount_minor,
                    daily_seconds_cap=spec.daily_seconds_cap,
                    test_mode=True,
                )
            )
            await db.commit()
        external = client or httpx.AsyncClient()
        try:
            response = await external.post(
                "https://api.razorpay.com/v1/subscriptions",
                auth=(
                    self.settings.razorpay_test_key_id,
                    self.settings.razorpay_test_key_secret.get_secret_value(),
                ),
                json={
                    "plan_id": plan_id,
                    "total_count": 12,
                    "quantity": 1,
                    "customer_notify": False,
                },
                timeout=15,
                follow_redirects=False,
            )
            if response.status_code not in (200, 201) or len(response.content) > 65536:
                raise ValueError()
            result = response.json()
            subscription_id = result["id"]
            if not _SUB_RE.fullmatch(subscription_id) or result.get("plan_id") != plan_id:
                raise ValueError()
            async with self.factory() as db:
                await self.lock_entitlement(db, owner)
                prior = await db.get(VoiceSubscription, local_id, with_for_update=True)
                assert prior is not None
                prior.external_id, prior.status = subscription_id, "created"
                await db.commit()
            return {
                "subscription_id": subscription_id,
                "key_id": self.settings.razorpay_test_key_id,
                "plan_code": spec.code,
                "amount_minor": spec.amount_minor,
                "currency": spec.currency,
                "test_mode": True,
            }
        except Exception:
            raise HTTPException(
                503, "Checkout outcome is uncertain; operator reconciliation is required."
            ) from None
        finally:
            if client is None:
                await external.aclose()

    async def receive(self, raw: bytes, signature: str, event_id: str) -> dict[str, Any]:
        test_gate(self.settings)
        secret = self.settings.razorpay_test_webhook_secret.get_secret_value()
        if len(secret) < 32:
            raise HTTPException(503, "Test billing signature verification is unavailable.")
        if (
            not isinstance(signature, str)
            or not re.fullmatch(r"[a-fA-F0-9]{64}", signature)
            or not hmac.compare_digest(
                hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest(), signature.lower()
            )
        ):
            raise HTTPException(401, "Billing event signature is invalid.")
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,120}", event_id or "") or not raw or len(raw) > 65536:
            raise HTTPException(422, "Billing event contract is invalid.")
        try:
            body = json.loads(raw, object_pairs_hook=_pairs)
            event = body["event"]
            entity = body["payload"]["subscription"]["entity"]
            sub_id = entity["id"]
            if not isinstance(event, str) or len(event) > 80 or not _SUB_RE.fullmatch(sub_id):
                raise ValueError()
            stamp = body["created_at"]
            if type(stamp) is not int:
                raise ValueError()
            when = datetime.fromtimestamp(stamp, UTC)
            if when.timestamp() > datetime.now(UTC).timestamp() + 30:
                raise ValueError()
        except (KeyError, TypeError, ValueError, OverflowError, RecursionError):
            raise HTTPException(422, "Billing event contract is invalid.") from None
        digest = hashlib.sha256(raw).hexdigest()
        async with self.factory() as db:
            hint = await db.scalar(
                select(VoiceSubscription).where(VoiceSubscription.external_id == sub_id)
            )
            if not hint:
                raise HTTPException(409, "Subscription has no server-owned binding.")
            await self.lock_entitlement(db, hint.user_id)
            subscription = await db.get(VoiceSubscription, hint.id, with_for_update=True)
            assert subscription is not None
            prior = await db.get(VoiceBillingReceipt, event_id)
            if prior:
                if prior.digest != digest:
                    raise HTTPException(
                        409, "Billing event identifier conflicts with its stored payload."
                    )
                return {"received": True, "duplicate": True}
            if await db.scalar(
                select(VoiceBillingReceipt.id).where(VoiceBillingReceipt.digest == digest)
            ):
                return {"received": True, "duplicate": True}
            receipt = VoiceBillingReceipt(
                id=event_id, digest=digest, event=event, subscription_id=sub_id, status="ignored"
            )
            if subscription.last_event_at and when <= subscription.last_event_at:
                receipt.status = "stale"
            elif subscription.status in ("cancelled", "halted"):
                receipt.status = "terminal"
            elif entity.get("plan_id") != subscription.plan_id:
                receipt.status = "quarantined"
            elif event == "subscription.charged":
                try:
                    start, end = entity["current_start"], entity["current_end"]
                    if type(start) is not int or type(end) is not int or end <= start:
                        raise ValueError()
                    start_dt = datetime.fromtimestamp(start, UTC)
                    end_dt = datetime.fromtimestamp(end, UTC)
                    payment = body["payload"]["payment"]["entity"]
                    if (
                        not isinstance(payment, dict)
                        or payment.get("status") != "captured"
                        or payment.get("captured") is not True
                    ):
                        raise ValueError()
                    payment_id_raw = payment.get("id")
                    payment_id = (
                        payment_id_raw
                        if isinstance(payment_id_raw, str) and _PAY_RE.fullmatch(payment_id_raw)
                        else None
                    )
                    existing = await db.scalar(
                        select(VoiceFundingPeriod).where(
                            VoiceFundingPeriod.subscription_id == sub_id,
                            VoiceFundingPeriod.period_start == start_dt,
                        )
                    )
                    if existing:
                        if (
                            existing.period_end != end_dt
                            or existing.included_seconds != subscription.included_seconds
                        ):
                            raise ValueError()
                    else:
                        db.add(
                            VoiceFundingPeriod(
                                user_id=subscription.user_id,
                                subscription_id=sub_id,
                                plan_id=subscription.plan_id,
                                period_start=start_dt,
                                period_end=end_dt,
                                included_seconds=subscription.included_seconds,
                                status="funded_test",
                            )
                        )
                    if payment_id:
                        subscription.razorpay_payment_id = payment_id
                    if await _has_table(db, "voice_invoices"):
                        existing_inv = None
                        if payment_id:
                            existing_inv = await db.scalar(
                                select(VoiceInvoice.id).where(
                                    VoiceInvoice.payment_id == payment_id
                                )
                            )
                        if existing_inv is None:
                            plan_code = _infer_plan_code(subscription, self.settings)
                            spec = get_plan(plan_code)
                            amount_minor = (
                                subscription.amount_minor
                                if subscription.amount_minor is not None
                                else spec.amount_minor
                            )
                            subtotal, tax, total, tax_label = compute_tax_split(
                                amount_minor, self.settings
                            )
                            inv_no = await _next_invoice_number(
                                db, when, test_mode=subscription.test_mode
                            )
                            db.add(
                                VoiceInvoice(
                                    id=uuid.uuid4(),
                                    invoice_number=inv_no,
                                    user_id=subscription.user_id,
                                    subscription_id=sub_id,
                                    payment_id=payment_id,
                                    plan_code=spec.code,
                                    plan_name=spec.name,
                                    currency=subscription.currency or spec.currency,
                                    subtotal_minor=subtotal,
                                    tax_minor=tax,
                                    total_minor=total,
                                    tax_label=tax_label,
                                    status="paid",
                                    test_mode=subscription.test_mode,
                                    period_start=start_dt,
                                    period_end=end_dt,
                                    issued_at=when,
                                )
                            )
                    subscription.status, subscription.last_event_at = "active", when
                    receipt.status = "processed_test"
                except (KeyError, TypeError, ValueError, OverflowError, RecursionError):
                    receipt.status = "quarantined"
            elif event in ("subscription.cancelled", "subscription.halted"):
                subscription.status = event.split(".")[1]
                subscription.last_event_at = when
                receipt.status = "processed_test"
            db.add(receipt)
            await db.commit()
            return {"received": True, "duplicate": False}


class BillingPortalService(VoiceSessionService):
    """Owner-scoped billing summary, cancel, refund, and printable invoice receipt."""

    def _billing_ready(self) -> tuple[bool, bool]:
        """Return (billing_enabled, test_mode)."""
        try:
            test_gate(self.settings)
            return True, True
        except HTTPException:
            return False, True

    async def _voice_seconds_in_period(
        self, db: AsyncSession, owner: uuid.UUID, start: datetime | None, end: datetime | None
    ) -> int:
        from app.models.db.voice import VoiceEntitlement

        ent = await db.scalar(
            select(VoiceEntitlement).where(VoiceEntitlement.user_id == owner)
        )
        if ent is None:
            return 0
        if start is None or end is None:
            return int(ent.consumed_seconds)
        ent_start = _as_utc(ent.period_start)
        ent_end = _as_utc(ent.period_end)
        if ent_start is not None and ent_end is not None and ent_start <= end and ent_end >= start:
            return int(ent.consumed_seconds)
        return 0

    async def summary(self, owner: uuid.UUID) -> dict[str, Any]:
        billing_enabled, test_mode = self._billing_ready()
        now = datetime.now(UTC)
        async with self.factory() as db:
            questions_used = int(
                await db.scalar(
                    select(func.count())
                    .select_from(CustomerPolicyTurn)
                    .where(CustomerPolicyTurn.owner_id == owner)
                )
                or 0
            )
            folders_used = int(
                await db.scalar(
                    select(func.count())
                    .select_from(CustomerPolicy)
                    .where(CustomerPolicy.owner_id == owner)
                )
                or 0
            )
            sub = await db.scalar(
                select(VoiceSubscription)
                .where(VoiceSubscription.user_id == owner)
                .order_by(VoiceSubscription.last_event_at.desc().nulls_last())
            )
            invoices: list[VoiceInvoice] = []
            if await _has_table(db, "voice_invoices"):
                invoices = list(
                    (
                        await db.scalars(
                            select(VoiceInvoice)
                            .where(VoiceInvoice.user_id == owner)
                            .order_by(VoiceInvoice.issued_at.desc())
                        )
                    ).all()
                )
            active_period = await db.scalar(
                select(VoiceFundingPeriod)
                .where(
                    VoiceFundingPeriod.user_id == owner,
                    VoiceFundingPeriod.status.in_(("funded_test", "funded_live")),
                    VoiceFundingPeriod.period_end > now,
                )
                .order_by(VoiceFundingPeriod.period_end.desc())
            )
            current_code: PlanCode = "free"
            if sub and sub.status == "active" and active_period is not None:
                current_code = _infer_plan_code(sub, self.settings)
            current_spec = get_plan(current_code)
            voice_used_s = await self._voice_seconds_in_period(
                db,
                owner,
                _as_utc(active_period.period_start) if active_period else None,
                _as_utc(active_period.period_end) if active_period else None,
            )
            voice_included_s = active_period.included_seconds if active_period else 0
            voice_remaining_s = max(0, voice_included_s - voice_used_s)

            sub_payload: dict[str, Any] | None = None
            if sub and sub.external_id:
                latest_inv = next(
                    (inv for inv in invoices if inv.subscription_id == sub.external_id), None
                )
                issued_at = _as_utc(latest_inv.issued_at) if latest_inv else None
                eligible, reason = (
                    evaluate_refund_eligibility(
                        issued_at=issued_at,
                        now=now,
                        voice_seconds_used=voice_used_s,
                        already_refunded=latest_inv.status == "refunded",
                        has_payment_id=bool(latest_inv.payment_id or sub.razorpay_payment_id),
                    )
                    if latest_inv is not None and issued_at is not None
                    else (False, "No paid invoice is available to refund yet.")
                )
                sub_payload = {
                    "subscription_id": sub.external_id,
                    "plan_code": _infer_plan_code(sub, self.settings),
                    "status": sub.status,
                    "test_mode": sub.test_mode,
                    "cancel_requested": sub.cancel_requested_at is not None,
                    "cancel_requested_at": (
                        _as_utc(sub.cancel_requested_at).isoformat()  # type: ignore[union-attr]
                        if sub.cancel_requested_at
                        else None
                    ),
                    "refund_status": sub.refund_status,
                    "period_end": (
                        _as_utc(active_period.period_end).isoformat()  # type: ignore[union-attr]
                        if active_period
                        else None
                    ),
                    "refund_eligible": eligible,
                    "refund_reason": reason,
                }

            plan_list = [
                serialize_plan(
                    PLANS["free"],
                    checkout_ready=False,
                ),
                serialize_plan(
                    PLANS["voice_starter"],
                    checkout_ready=billing_enabled
                    and bool(
                        _PLAN_RE.fullmatch(resolve_test_plan_id(self.settings, "voice_starter"))
                    ),
                ),
                serialize_plan(
                    PLANS["family_pro"],
                    checkout_ready=billing_enabled
                    and bool(
                        _PLAN_RE.fullmatch(resolve_test_plan_id(self.settings, "family_pro"))
                    ),
                ),
            ]
            return {
                "billing_enabled": billing_enabled,
                "live_billing_enabled": False,
                "test_mode": test_mode,
                "quota_enforcement_active": self.settings.billing_enforce_quotas,
                "seller_legal_name": self.settings.billing_seller_legal_name,
                "gst_enabled": self.settings.billing_gst_enabled,
                "current_plan": current_code,
                "current_plan_name": current_spec.name,
                "plans": plan_list,
                "usage": {
                    "policy_questions_used": questions_used,
                    "policy_questions_limit": current_spec.policy_question_limit,
                    "policy_question_scope": current_spec.policy_question_scope,
                    "policy_folders_used": folders_used,
                    "policy_folders_limit": current_spec.policy_folder_limit,
                    "voice_seconds_included": voice_included_s,
                    "voice_seconds_used": voice_used_s,
                    "voice_seconds_remaining": voice_remaining_s,
                    "voice_max_call_seconds": current_spec.max_call_seconds,
                    "voice_daily_seconds_cap": current_spec.daily_seconds_cap,
                },
                "subscription": sub_payload,
                "invoices": [self._serialize_invoice(inv) for inv in invoices],
            }

    def _serialize_invoice(self, inv: VoiceInvoice) -> dict[str, Any]:
        return {
            "id": str(inv.id),
            "invoice_number": inv.invoice_number,
            "subscription_id": inv.subscription_id,
            "payment_id": inv.payment_id,
            "plan_code": inv.plan_code,
            "plan_name": inv.plan_name,
            "currency": inv.currency,
            "subtotal_minor": inv.subtotal_minor,
            "tax_minor": inv.tax_minor,
            "total_minor": inv.total_minor,
            "tax_label": inv.tax_label,
            "status": inv.status,
            "test_mode": inv.test_mode,
            "period_start": _as_utc(inv.period_start).isoformat(),  # type: ignore[union-attr]
            "period_end": _as_utc(inv.period_end).isoformat(),  # type: ignore[union-attr]
            "issued_at": _as_utc(inv.issued_at).isoformat(),  # type: ignore[union-attr]
            "refund_id": inv.refund_id,
            "refunded_at": (
                _as_utc(inv.refunded_at).isoformat() if inv.refunded_at else None  # type: ignore[union-attr]
            ),
        }

    async def invoice_receipt(self, owner: uuid.UUID, invoice_id: uuid.UUID) -> dict[str, Any]:
        async with self.factory() as db:
            inv = await db.scalar(
                select(VoiceInvoice).where(
                    VoiceInvoice.id == invoice_id,
                    VoiceInvoice.user_id == owner,
                )
            )
            if inv is None:
                raise HTTPException(404, "Invoice not found.")
            return {
                "seller_legal_name": self.settings.billing_seller_legal_name,
                "seller_gstin": self.settings.billing_seller_gstin or None,
                "invoice": self._serialize_invoice(inv),
                "policy_note": (
                    "Cancel anytime from Billing to stop the next renewal. "
                    "Full refunds are eligible within 7 calendar days when under "
                    "2 voice minutes have been used in the billing period."
                ),
            }

    async def cancel(
        self,
        owner: uuid.UUID,
        subscription_id: str,
        request_key: uuid.UUID,
        reason: str | None = None,
        client: httpx.AsyncClient | None = None,
    ) -> dict[str, Any]:
        test_gate(self.settings)
        if not _SUB_RE.fullmatch(subscription_id):
            raise HTTPException(422, "Invalid subscription identifier.")
        async with self.factory() as db:
            prior = await db.scalar(
                select(BillingActionReceipt).where(
                    BillingActionReceipt.user_id == owner,
                    BillingActionReceipt.request_key == request_key,
                )
            )
            if prior:
                return {
                    "action": prior.action,
                    "status": prior.status,
                    "subscription_id": prior.subscription_id,
                    "duplicate": True,
                }
            sub = await db.scalar(
                select(VoiceSubscription)
                .where(
                    VoiceSubscription.user_id == owner,
                    VoiceSubscription.external_id == subscription_id,
                )
                .with_for_update()
            )
            if sub is None:
                raise HTTPException(404, "Subscription not found.")
            if sub.status in ("cancelled", "halted"):
                raise HTTPException(409, "Subscription is already cancelled.")
            if sub.cancel_requested_at is not None:
                raise HTTPException(409, "Renewal cancellation has already been requested.")
            local_id = sub.id
        external = client or httpx.AsyncClient()
        try:
            response = await external.post(
                f"https://api.razorpay.com/v1/subscriptions/{subscription_id}/cancel",
                auth=(
                    self.settings.razorpay_test_key_id,
                    self.settings.razorpay_test_key_secret.get_secret_value(),
                ),
                json={"cancel_at_cycle_end": 1},
                timeout=15,
                follow_redirects=False,
            )
            if response.status_code not in (200, 201):
                raise ValueError()
        except Exception:
            raise HTTPException(
                503, "Cancellation outcome is uncertain; refresh billing status before retrying."
            ) from None
        finally:
            if client is None:
                await external.aclose()
        now = datetime.now(UTC)
        async with self.factory() as db:
            sub = await db.get(VoiceSubscription, local_id, with_for_update=True)
            assert sub is not None
            sub.cancel_requested_at = now
            db.add(
                BillingActionReceipt(
                    id=uuid.uuid4(),
                    user_id=owner,
                    request_key=request_key,
                    subscription_id=subscription_id,
                    action="cancel",
                    status="cancel_scheduled",
                    external_ref=subscription_id,
                    reason=(reason or "").strip()[:240] or None,
                )
            )
            await db.commit()
        return {
            "action": "cancel",
            "status": "cancel_scheduled",
            "subscription_id": subscription_id,
            "duplicate": False,
        }

    async def refund(
        self,
        owner: uuid.UUID,
        subscription_id: str,
        request_key: uuid.UUID,
        reason: str | None = None,
        client: httpx.AsyncClient | None = None,
    ) -> dict[str, Any]:
        test_gate(self.settings)
        if not _SUB_RE.fullmatch(subscription_id):
            raise HTTPException(422, "Invalid subscription identifier.")
        now = datetime.now(UTC)
        async with self.factory() as db:
            prior = await db.scalar(
                select(BillingActionReceipt).where(
                    BillingActionReceipt.user_id == owner,
                    BillingActionReceipt.request_key == request_key,
                )
            )
            if prior:
                return {
                    "action": prior.action,
                    "status": prior.status,
                    "subscription_id": prior.subscription_id,
                    "refund_id": prior.external_ref,
                    "duplicate": True,
                }
            sub = await db.scalar(
                select(VoiceSubscription)
                .where(
                    VoiceSubscription.user_id == owner,
                    VoiceSubscription.external_id == subscription_id,
                )
                .with_for_update()
            )
            if sub is None:
                raise HTTPException(404, "Subscription not found.")
            inv = await db.scalar(
                select(VoiceInvoice)
                .where(
                    VoiceInvoice.user_id == owner,
                    VoiceInvoice.subscription_id == subscription_id,
                )
                .order_by(VoiceInvoice.issued_at.desc())
                .with_for_update()
            )
            if inv is None:
                raise HTTPException(409, "No paid invoice is available to refund yet.")
            voice_used_s = await self._voice_seconds_in_period(
                db, owner, _as_utc(inv.period_start), _as_utc(inv.period_end)
            )
            payment_id = inv.payment_id or sub.razorpay_payment_id
            eligible, msg = evaluate_refund_eligibility(
                issued_at=_as_utc(inv.issued_at) or now,
                now=now,
                voice_seconds_used=voice_used_s,
                already_refunded=inv.status == "refunded",
                has_payment_id=bool(payment_id),
            )
            if not eligible or not payment_id:
                raise HTTPException(409, msg)
            local_sub_id = sub.id
            inv_id = inv.id
            refund_amount = inv.total_minor
        external = client or httpx.AsyncClient()
        refund_id = ""
        try:
            response = await external.post(
                f"https://api.razorpay.com/v1/payments/{payment_id}/refund",
                auth=(
                    self.settings.razorpay_test_key_id,
                    self.settings.razorpay_test_key_secret.get_secret_value(),
                ),
                json={"amount": refund_amount, "speed": "normal"},
                timeout=15,
                follow_redirects=False,
            )
            if response.status_code not in (200, 201) or len(response.content) > 65536:
                raise ValueError()
            payload = response.json()
            rid = payload.get("id")
            if not isinstance(rid, str) or not re.fullmatch(r"rfnd_[A-Za-z0-9]{1,100}", rid):
                raise ValueError()
            refund_id = rid
        except Exception:
            raise HTTPException(
                503, "Refund outcome is uncertain; operator reconciliation is required."
            ) from None
        finally:
            if client is None:
                await external.aclose()
        async with self.factory() as db:
            sub = await db.get(VoiceSubscription, local_sub_id, with_for_update=True)
            inv = await db.get(VoiceInvoice, inv_id, with_for_update=True)
            assert sub is not None and inv is not None
            inv.status = "refunded"
            inv.refund_id = refund_id
            inv.refunded_at = now
            sub.status = "cancelled"
            sub.refund_status = "refunded"
            if sub.cancel_requested_at is None:
                sub.cancel_requested_at = now
            periods = (
                await db.scalars(
                    select(VoiceFundingPeriod).where(
                        VoiceFundingPeriod.user_id == owner,
                        VoiceFundingPeriod.subscription_id == subscription_id,
                        VoiceFundingPeriod.period_end > now,
                    )
                )
            ).all()
            for period in periods:
                period.status = "refunded"
            db.add(
                BillingActionReceipt(
                    id=uuid.uuid4(),
                    user_id=owner,
                    request_key=request_key,
                    subscription_id=subscription_id,
                    action="refund",
                    status="refunded",
                    external_ref=refund_id,
                    reason=(reason or "").strip()[:240] or None,
                )
            )
            await db.commit()
        return {
            "action": "refund",
            "status": "refunded",
            "subscription_id": subscription_id,
            "refund_id": refund_id,
            "duplicate": False,
        }


async def enforce_policy_question_quota(
    db: AsyncSession, owner: uuid.UUID, settings: Settings
) -> None:
    """Optional free-tier quota guard (active only when BILLING_ENFORCE_QUOTAS=true)."""
    if not settings.billing_enforce_quotas:
        return
    now = datetime.now(UTC)
    active_period = await db.scalar(
        select(VoiceFundingPeriod)
        .where(
            VoiceFundingPeriod.user_id == owner,
            VoiceFundingPeriod.status.in_(("funded_test", "funded_live")),
            VoiceFundingPeriod.period_end > now,
        )
        .order_by(VoiceFundingPeriod.period_end.desc())
    )
    sub = await db.scalar(
        select(VoiceSubscription).where(
            VoiceSubscription.user_id == owner, VoiceSubscription.status == "active"
        )
    )
    plan_code: PlanCode = (
        _infer_plan_code(sub, settings) if sub is not None and active_period is not None else "free"
    )
    spec = get_plan(plan_code)
    stmt = (
        select(func.count())
        .select_from(CustomerPolicyTurn)
        .where(CustomerPolicyTurn.owner_id == owner)
    )
    if spec.policy_question_scope == "monthly":
        since = now - timedelta(days=30)
        stmt = stmt.where(CustomerPolicyTurn.created_at >= since)
    used = int(await db.scalar(stmt) or 0)
    if used >= spec.policy_question_limit:
        raise HTTPException(
            402,
            f"Your {spec.name} plan includes {spec.policy_question_limit} policy questions. "
            "Upgrade on Billing to continue asking.",
        )
