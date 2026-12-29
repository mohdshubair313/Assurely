"""Tests for multi-tier plans, invoices, tax split, cancel, refund, and optional quota guard."""

from __future__ import annotations

import hashlib
import hmac
import json
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import HTTPException
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.config import Settings
from app.models.db.customer_policy import (
    CustomerMember,
    CustomerPolicy,
    CustomerPolicyTurn,
)
from app.models.db.user import User
from app.models.db.voice import VoiceEntitlement
from app.models.db.voice_lifecycle import (
    BillingActionReceipt,
    VoiceBillingReceipt,
    VoiceFundingPeriod,
    VoiceInvoice,
    VoiceSubscription,
)
from app.voice.billing import (
    BillingPortalService,
    TestBillingService,
    enforce_policy_question_quota,
)
from app.voice.plans import (
    compute_tax_split,
    evaluate_refund_eligibility,
    format_invoice_number,
    get_plan,
)

WEBHOOK_SECRET = "s" * 40


def _settings(**overrides: object) -> Settings:
    data: dict[str, object] = {
        "environment": "staging",
        "voice_billing_test_enabled": True,
        "voice_test_subjects": [],
        "razorpay_test_key_id": "rzp_test_synthetic",
        "razorpay_test_key_secret": "synthetic_secret",
        "razorpay_test_webhook_secret": WEBHOOK_SECRET,
        "voice_test_starter_plan_id": "plan_starter01",
        "voice_test_pro_plan_id": "plan_pro01",
    }
    data.update(overrides)
    return Settings(_env_file=None, **data)


def test_plan_catalog_and_tax_split() -> None:
    free = get_plan("free")
    starter = get_plan("voice_starter")
    pro = get_plan("family_pro")
    assert free.policy_question_limit == 3
    assert starter.amount_minor == 19900 and starter.voice_seconds_per_period == 600
    assert pro.amount_minor == 49900 and pro.voice_seconds_per_period == 1500

    sub0, tax0, tot0, label0 = compute_tax_split(19900, _settings(billing_gst_enabled=False))
    assert (sub0, tax0, tot0) == (19900, 0, 19900)
    assert "Not GST-registered" in label0

    sub1, tax1, tot1, label1 = compute_tax_split(
        19900, _settings(billing_gst_enabled=True, billing_seller_gstin="27AABCU9603R1ZM")
    )
    assert sub1 + tax1 == tot1 == 19900 and tax1 > 0
    assert "GST 18%" in label1

    now = datetime(2026, 12, 29, tzinfo=UTC)
    assert format_invoice_number(1, now, test_mode=True) == "ASR-TEST-2026-00001"
    assert format_invoice_number(7, now, test_mode=False) == "ASR-FY2627-00007"


def test_refund_eligibility_rules() -> None:
    now = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    ok, _ = evaluate_refund_eligibility(
        issued_at=now - timedelta(days=2),
        now=now,
        voice_seconds_used=60,
        already_refunded=False,
        has_payment_id=True,
    )
    assert ok is True

    used_too_much, _ = evaluate_refund_eligibility(
        issued_at=now - timedelta(days=1),
        now=now,
        voice_seconds_used=120,
        already_refunded=False,
        has_payment_id=True,
    )
    assert used_too_much is False

    too_late, _ = evaluate_refund_eligibility(
        issued_at=now - timedelta(days=8),
        now=now,
        voice_seconds_used=0,
        already_refunded=False,
        has_payment_id=True,
    )
    assert too_late is False


@pytest.mark.asyncio
async def test_checkout_webhook_invoice_cancel_refund_and_quota(
    tmp_path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_path = tmp_path / "billing_test.sqlite"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_path.as_posix()}")

    @event.listens_for(engine.sync_engine, "connect")
    def _configure_sqlite(conn, _record) -> None:
        conn.create_function("clock_timestamp", 0, lambda: datetime.now(UTC).isoformat())
        conn.create_function("now", 0, lambda: datetime.now(UTC).isoformat())
        conn.create_function("gen_random_uuid", 0, lambda: uuid.uuid4().hex)

    async def _fake_now(_db: object) -> datetime:
        return datetime.now(UTC)

    monkeypatch.setattr(TestBillingService, "now", staticmethod(_fake_now))

    async with engine.begin() as conn:
        for table in (
            User.__table__,
            VoiceEntitlement.__table__,
            VoiceSubscription.__table__,
            VoiceFundingPeriod.__table__,
            VoiceBillingReceipt.__table__,
            VoiceInvoice.__table__,
            BillingActionReceipt.__table__,
            CustomerPolicy.__table__,
            CustomerMember.__table__,
            CustomerPolicyTurn.__table__,
        ):
            await conn.run_sync(table.create)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    owner = uuid.uuid4()
    async with factory() as db, db.begin():
        db.add(User(id=owner, role="customer", created_at=datetime.now(UTC)))

    cfg = _settings(voice_test_subjects=[str(owner)])
    svc = TestBillingService(factory, cfg)
    portal = BillingPortalService(factory, cfg)

    calls: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append((request.method, request.url.path))
        if request.url.path == "/v1/subscriptions":
            return httpx.Response(201, json={"id": "sub_starter999", "plan_id": "plan_starter01"})
        if request.url.path == "/v1/subscriptions/sub_starter999/cancel":
            body = json.loads(request.content)
            assert body == {"cancel_at_cycle_end": 1}
            return httpx.Response(200, json={"id": "sub_starter999", "status": "active"})
        if request.url.path == "/v1/payments/pay_test123/refund":
            body = json.loads(request.content)
            assert body["amount"] == 19900
            return httpx.Response(200, json={"id": "rfnd_test001", "status": "processed"})
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        checkout_res = await svc.checkout(
            owner, uuid.uuid4(), client=client, plan_code="voice_starter"
        )
        assert checkout_res["subscription_id"] == "sub_starter999"
        assert checkout_res["amount_minor"] == 19900

        now_ts = int(datetime.now(UTC).timestamp())
        event_body = {
            "event": "subscription.charged",
            "created_at": now_ts - 5,
            "payload": {
                "subscription": {
                    "entity": {
                        "id": "sub_starter999",
                        "plan_id": "plan_starter01",
                        "current_start": now_ts - 60,
                        "current_end": now_ts + 30 * 86400,
                    }
                },
                "payment": {
                    "entity": {
                        "id": "pay_test123",
                        "status": "captured",
                        "captured": True,
                    }
                },
            },
        }
        raw = json.dumps(event_body).encode()
        sig = hmac.new(WEBHOOK_SECRET.encode(), raw, hashlib.sha256).hexdigest()
        wh_res = await svc.receive(raw, sig, "evt_charge_01")
        assert wh_res == {"received": True, "duplicate": False}
        dup_res = await svc.receive(raw, sig, "evt_charge_01")
        assert dup_res == {"received": True, "duplicate": True}

        summary = await portal.summary(owner)
        assert summary["current_plan"] == "voice_starter"
        assert summary["usage"]["voice_seconds_remaining"] == 600
        assert len(summary["invoices"]) == 1
        inv = summary["invoices"][0]
        assert inv["invoice_number"] == f"ASR-TEST-{datetime.now(UTC).year}-00001"
        assert inv["status"] == "paid"
        assert summary["subscription"]["refund_eligible"] is True

        receipt_res = await portal.invoice_receipt(owner, uuid.UUID(inv["id"]))
        assert receipt_res["invoice"]["payment_id"] == "pay_test123"

        cancel_key = uuid.uuid4()
        c1 = await portal.cancel(owner, "sub_starter999", cancel_key, "Testing cancel", client)
        assert c1["status"] == "cancel_scheduled"
        c2 = await portal.cancel(owner, "sub_starter999", cancel_key, "Testing cancel", client)
        assert c2["duplicate"] is True

        refund_key = uuid.uuid4()
        r1 = await portal.refund(owner, "sub_starter999", refund_key, "Testing refund", client)
        assert r1["refund_id"] == "rfnd_test001"
        r2 = await portal.refund(owner, "sub_starter999", refund_key, "Testing refund", client)
        assert r2["duplicate"] is True

    async with factory() as db:
        refreshed_inv = await db.scalar(select(VoiceInvoice))
        assert refreshed_inv is not None
        assert refreshed_inv.status == "refunded"
        assert refreshed_inv.refund_id == "rfnd_test001"
        period = await db.scalar(select(VoiceFundingPeriod))
        assert period is not None and period.status == "refunded"

        # Free quota enforcement check (now refunded -> back on free plan, limit 3)
        pol = CustomerPolicy(
            id=uuid.uuid4(),
            owner_id=owner,
            request_key=uuid.uuid4(),
            name="P",
            product_kind="health",
            employer=False,
            consent_version="2026-11-04",
        )
        mem = CustomerMember(
            id=uuid.uuid4(),
            policy_id=pol.id,
            owner_id=owner,
            request_key=uuid.uuid4(),
            name="M",
            details={},
        )
        db.add_all([pol, mem])
        await db.flush()
        for idx in range(3):
            db.add(
                CustomerPolicyTurn(
                    id=uuid.uuid4(),
                    policy_id=pol.id,
                    owner_id=owner,
                    member_id=mem.id,
                    request_key=uuid.uuid4(),
                    request_digest=str(idx) * 64,
                    question="Q?",
                    topic="waiting_period",
                    inputs={},
                    response={},
                )
            )
        await db.flush()
        await enforce_policy_question_quota(db, owner, _settings(billing_enforce_quotas=False))
        with pytest.raises(HTTPException) as exc:
            await enforce_policy_question_quota(db, owner, _settings(billing_enforce_quotas=True))
        assert exc.value.status_code == 402

    assert ("POST", "/v1/subscriptions") in calls
    assert ("POST", "/v1/subscriptions/sub_starter999/cancel") in calls
    assert ("POST", "/v1/payments/pay_test123/refund") in calls
    await engine.dispose()
