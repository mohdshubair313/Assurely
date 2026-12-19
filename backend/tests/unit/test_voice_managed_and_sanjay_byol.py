"""Regression tests for managed Vaani lifecycle fixes, reconciliation, and Sanjay BYOL turns."""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from cryptography.fernet import Fernet
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.api.v1 import voice_development as dev_api
from app.core.config import Settings
from app.core.exception_log import safe_exception
from app.core.security import require_authenticated_user_id
from app.graph.nodes.guardrail import check_ranking_language, check_unlicensed_advice
from app.models.db.advisor_review import AdvisorDecision
from app.models.db.voice import VoiceEntitlement, VoiceSession
from app.models.db.voice_lifecycle import VoiceManagedOperation
from app.models.db.voice_provider import VoiceProviderCall, VoiceProviderEvent
from app.voice.byol import SAFE_RESPONSE, BindingDeniedError, ByolTurn, authorize_connection
from app.voice.byol_evidence import VoiceByolEvidenceService
from app.voice.events import _reconcile, process_events
from app.voice.managed import ManagedVoiceService
from app.voice.managed_provider import (
    ManagedEndpointError,
    ManagedVaaniProvider,
    managed_connection_url,
)
from app.voice.vaani import VaaniError

AGENT = uuid.UUID("00000000-0000-4000-8000-000000000123")


@pytest.mark.parametrize(("url", "reason", "host"), [
    ("wss://wrong.example.com/path-private", "hostname_not_allowlisted", "wrong.example.com"),
    ("wss://livekit.vaaniresearch.com?token=private", "query_or_fragment", None),
    ("wss://private@wrong.example.com", "credentials_in_url", None),
    ("ws://livekit.vaaniresearch.com/path-private", "insecure_scheme", "livekit.vaaniresearch.com"),
    ("http://livekit.vaaniresearch.com/private", "insecure_scheme", "livekit.vaaniresearch.com"),
    ("livekit.vaaniresearch.com/path-private", "missing_scheme", None),
    ("https://livekit.vaaniresearch.com:8443/path-private", "unexpected_port", None),
    ("https://livekit.vaaniresearch.com/path-private#private", "query_or_fragment", None),
])
def test_restricted_endpoint_diagnostic_omits_url_secrets(
    url: str, reason: str, host: str | None,
) -> None:
    with pytest.raises(ManagedEndpointError) as exc:
        managed_connection_url(url)
    record = safe_exception(exc.value)
    assert record["voice_endpoint_reason"] == reason
    assert record.get("voice_endpoint_hostname") == host
    assert "private" not in str(record)


@pytest.mark.asyncio
@pytest.mark.parametrize("url,expected", [
    ("wss://livekit.vaaniresearch.com", "wss://livekit.vaaniresearch.com"),
    ("https://server.vaanivoice.ai:443/voice", "wss://server.vaanivoice.ai:443/voice"),
    ("https://server.vaanivoice.ai.example.test", None),
])
async def test_managed_connect_normalizes_secure_livekit_endpoint(
    url: str, expected: str | None,
) -> None:
    def response(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, request=request, json={
            "lk_url": url,
            "lk_token": "synthetic-scoped-token-only",
            "room_name": "synthetic_room",
        })

    async with httpx.AsyncClient(transport=httpx.MockTransport(response)) as client:
        provider = ManagedVaaniProvider(_settings(uuid.uuid4()), client)
        token = SecretStr("synthetic-session-token")
        if expected is not None:
            assert (await provider.connect(token)).lk_url == expected
        else:
            with pytest.raises(VaaniError) as exc:
                await provider.connect(token)
            assert exc.value.category == "connection_host"


def _settings(owner: uuid.UUID) -> Settings:
    return Settings(
        _env_file=None,
        environment="staging",
        auth_provider="clerk",
        auth_issuer="https://synthetic.clerk.test",
        auth_jwks_url="https://synthetic.clerk.test/.well-known/jwks.json",
        auth_authorized_parties=["https://assurely.synthetic.test"],
        advisor_subjects=[str(uuid.uuid4())],
        voice_development_enabled=True,
        vaani_dispatch_enabled=True,
        vaani_byol_enabled=True,
        vaani_ingress_enabled=True,
        vaani_dev_agent_reviewed=True,
        voice_case_binding_enabled=True,
        voice_tools_enabled=True,
        voice_byol_evidence_enabled=True,
        vaani_agent_id=str(AGENT),
        vaani_api_key=SecretStr("synthetic-private-key"),
        vaani_byol_token=SecretStr("synthetic-byol-" + "b" * 40),
        vaani_webhook_secret=SecretStr("synthetic-webhook-" + "w" * 40),
        vaani_staging_base_url="https://synthetic.trycloudflare.com",
        voice_test_subjects=[str(owner)],
        voice_token_encryption_key=SecretStr(Fernet.generate_key().decode()),
        voice_max_call_seconds=300,
    )


@pytest.mark.asyncio
async def test_managed_session_accepts_naive_iso_expiry_and_identifies_sanjay():
    seen_payloads = []

    def handler(request: httpx.Request) -> httpx.Response:
        import json

        seen_payloads.append(json.loads(request.content))
        return httpx.Response(
            200,
            json={
                "session_token": "synthetic.session.token.long",
                "expires_at": "2026-12-08T14:00:00",
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        provider = ManagedVaaniProvider(
            Settings(_env_file=None, vaani_api_key="synthetic", vaani_agent_id=str(AGENT)),
            client,
        )
        session = await provider.create(uuid.uuid4(), 180)
    assert session.expires_at.tzinfo == UTC
    assert session.expires_at == datetime(2026, 12, 8, 14, 0, 0, tzinfo=UTC)
    assert "Sanjay, Assurely's AI insurance guide" in seen_payloads[0]["initial_message"]
    assert not check_ranking_language(seen_payloads[0]["initial_message"])


def _fake_db_service(settings: Settings, owner: uuid.UUID, provider: object):
    now = datetime(2026, 12, 8, 12, 0, 0, tzinfo=UTC)
    ent = VoiceEntitlement(
        id=uuid.uuid4(),
        user_id=owner,
        provider="test",
        plan_code="local-mock",
        status="active",
        period_start=now - timedelta(days=1),
        period_end=now + timedelta(days=29),
        included_seconds=900,
        reserved_seconds=300,
        consumed_seconds=0,
        concurrency_limit=1,
        max_call_seconds=300,
    )
    session = VoiceSession(
        id=uuid.uuid4(),
        user_id=owner,
        provider="vaani",
        state="reserved",
        language="en",
        idempotency_key=uuid.uuid4(),
        request_digest="a" * 64,
        expires_at=now + timedelta(seconds=300),
        recovery_after=now + timedelta(seconds=45),
        reserved_seconds=300,
        consumed_seconds=0,
        consent_snapshot={},
        source_mode="synthetic-vaani",
        trace_id="trace",
        created_at=now,
    )
    op = VoiceManagedOperation(
        session_id=session.id,
        phase="pending_create",
        end_requested=False,
    )
    state = SimpleNamespace(ent=ent, session=session, call=None, op=op, ledger=[], commits=0)

    class FakeDB:
        def add(self, obj):
            if isinstance(obj, VoiceProviderCall):
                state.call = obj
            else:
                state.ledger.append(obj)

        async def flush(self):
            pass

        async def commit(self):
            state.commits += 1

        async def scalar(self, *_args, **_kwargs):
            return None

        async def get(self, model, key, **_kwargs):
            if model is VoiceManagedOperation and key == session.id:
                return state.op
            return None

    class Factory:
        def __call__(self):
            return self

        async def __aenter__(self):
            return FakeDB()

        async def __aexit__(self, *_args):
            pass

    svc = ManagedVoiceService(Factory(), settings, provider)  # type: ignore[arg-type]
    svc.now = AsyncMock(return_value=now)  # type: ignore[method-assign]
    svc.lock_entitlement = AsyncMock(return_value=ent)  # type: ignore[method-assign]
    svc.check_balance = AsyncMock()  # type: ignore[method-assign]
    svc.consent = AsyncMock(return_value=True)  # type: ignore[method-assign]

    async def locked(_db, req_owner, sid):
        assert req_owner == owner and sid == session.id
        return state.ent, state.session, state.call, state.op

    svc.locked = locked  # type: ignore[method-assign]
    return svc, state


@pytest.mark.asyncio
async def test_confirmed_create_rejection_releases_reservation_and_logs_sanitized_category(caplog):
    owner = uuid.uuid4()
    settings = _settings(owner)

    class FailingProvider:
        async def create(self, _ref, _cap):
            raise VaaniError("insufficient_balance", status_code=402)

    svc, state = _fake_db_service(settings, owner, FailingProvider())
    with caplog.at_level(logging.WARNING, logger="app.voice.managed"):
        await svc.advance(owner, state.session.id)

    assert state.session.state == "failed"
    assert state.op.phase == "ended"
    assert state.op.error_category == "vaani_insufficient_balance_402"
    assert state.ent.reserved_seconds == 0
    assert [(e.entry_type, e.seconds) for e in state.ledger] == [
        ("settlement", 0),
        ("release", 300),
    ]
    assert "vaani_insufficient_balance_402" in caplog.text
    assert settings.vaani_api_key.get_secret_value() not in caplog.text


@pytest.mark.asyncio
async def test_uncertain_create_remains_start_unknown_with_category_and_no_release():
    owner = uuid.uuid4()
    settings = _settings(owner)

    class TimeoutProvider:
        async def create(self, _ref, _cap):
            raise VaaniError("uncertain_transport")

    svc, state = _fake_db_service(settings, owner, TimeoutProvider())
    await svc.advance(owner, state.session.id)

    assert state.session.state == "reserved"
    assert state.op.phase == "start_unknown"
    assert state.op.error_category == "vaani_uncertain_transport"
    assert state.ent.reserved_seconds == 300
    assert state.ledger == []

    with pytest.raises(HTTPException) as exc:
        await svc.view(owner, state.session.id, material=True)
    assert exc.value.status_code == 409
    assert "vaani_uncertain_transport" in str(exc.value.detail)


@pytest.mark.asyncio
async def test_connect_410_and_terminate_410_do_not_loop_without_fabricating_usage():
    owner = uuid.uuid4()
    settings = _settings(owner)

    class ExpiredConnectProvider:
        async def connect(self, _token):
            raise VaaniError("session_expired", status_code=410)

        async def terminate(self, _token):
            raise VaaniError("session_expired", status_code=410)

    svc, state = _fake_db_service(settings, owner, ExpiredConnectProvider())
    token = svc.cipher().encrypt(b"synthetic.session.token.long").decode()
    state.op.phase = "ready"
    state.op.encrypted_token = token
    state.call = VoiceProviderCall(
        session_id=state.session.id,
        room="synthetic_room",
        agent_id=AGENT,
        synthetic=True,
        phase="ready",
    )

    await svc.advance(owner, state.session.id, connect=True)
    assert state.op.phase == "start_unknown"
    assert state.op.end_requested is True
    assert state.op.error_category == "vaani_session_expired_410"

    # Simulate elapsed lease; terminate gets 410 and settles in awaiting_usage without looping
    state.op.lease_until = datetime(2026, 12, 8, 11, 59, 0, tzinfo=UTC)
    await svc.advance(owner, state.session.id)
    assert state.op.phase == "awaiting_usage"
    assert state.op.lease_until is None
    assert state.ent.reserved_seconds == 300
    assert state.ledger == []


@pytest.mark.asyncio
async def test_operator_reconcile_settles_stuck_awaiting_usage_cleanly():
    owner = uuid.uuid4()
    settings = _settings(owner)
    svc, state = _fake_db_service(settings, owner, provider=object())
    state.op.phase = "awaiting_usage"
    state.op.end_requested = True
    state.op.encrypted_token = "encrypted"
    state.call = VoiceProviderCall(
        session_id=state.session.id,
        room="synthetic_room",
        agent_id=AGENT,
        synthetic=True,
        phase="termination_required",
    )

    view = await svc.operator_reconcile(owner, state.session.id, 0, "verified_zero_vaani_calls")
    assert view["phase"] == "ended"
    assert view["state"] == "ended"
    assert view["consumed_seconds"] == 0
    assert state.ent.reserved_seconds == 0
    assert state.ent.consumed_seconds == 0
    assert state.call.phase == "ended"
    assert state.call.measured_seconds == Decimal(0)
    assert state.op.encrypted_token is None
    assert [(e.entry_type, e.seconds) for e in state.ledger] == [
        ("settlement", 0),
        ("release", 300),
    ]

    with pytest.raises(HTTPException) as already:
        await svc.operator_reconcile(owner, state.session.id, 0, "duplicate")
    assert already.value.status_code == 409


_PT_NOW = datetime(2026, 12, 8, 12, 0, 0, tzinfo=UTC)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("duration", "expected"),
    [("84.970", "processed"), ("84.971", "processed"), ("84.972", "processed"),
     ("84.969", "quarantined"), (None, "quarantined")],
)
async def test_analysis_millisecond_rounding_preserves_terminal_settlement(duration, expected):
    owner = uuid.uuid4()
    svc, state = _fake_db_service(_settings(owner), owner, provider=object())
    state.session.created_at = _PT_NOW - timedelta(seconds=100)
    state.session.state = "ended"
    state.session.consumed_seconds = 85
    state.ent.reserved_seconds = 0
    state.ent.consumed_seconds = 85
    state.call = VoiceProviderCall(
        session_id=state.session.id, room="synthetic_room", agent_id=AGENT,
        synthetic=True, phase="ended", measured_seconds=Decimal("84.971"),
    )
    event = VoiceProviderEvent(
        event="call_postprocessing", event_at=_PT_NOW,
        duration=Decimal(duration) if duration is not None else None,
    )
    await _reconcile(AsyncMock(), svc, state.ent, state.session, state.call, event)
    assert event.status == expected
    assert state.call.phase == ("ended" if expected == "processed" else "reconciling")
    assert state.call.measured_seconds == Decimal("84.971")
    assert state.ent.consumed_seconds == 85 and state.ent.reserved_seconds == 0
    assert state.session.consumed_seconds == 85 and state.ledger == []


@pytest.mark.asyncio
async def test_expired_awaiting_usage_settles_bounded_by_termination_confirmation():
    owner = uuid.uuid4()
    settings = _settings(owner)
    svc, state = _fake_db_service(settings, owner, provider=object())
    state.session.created_at = _PT_NOW - timedelta(seconds=300)
    state.session.expires_at = _PT_NOW - timedelta(seconds=10)
    state.op.phase = "awaiting_usage"
    state.op.end_requested = True
    state.op.encrypted_token = "encrypted"
    state.op.updated_at = _PT_NOW - timedelta(seconds=120)
    state.call = VoiceProviderCall(
        session_id=state.session.id,
        room="synthetic_room",
        agent_id=AGENT,
        synthetic=True,
        phase="termination_required",
    )

    assert await svc.settle_expired(owner, state.session.id) is True
    assert state.session.state == "ended"
    assert state.session.consumed_seconds == 180
    assert state.session.error_category == "provider_expiry_settlement"
    assert state.ent.reserved_seconds == 0
    assert state.ent.consumed_seconds == 180
    assert [(e.entry_type, e.seconds) for e in state.ledger] == [
        ("settlement", 180),
        ("release", 120),
    ]
    assert state.call.phase == "ended"
    assert state.call.measured_seconds is None
    assert state.call.last_event_at is None
    assert state.op.phase == "ended"
    assert state.op.encrypted_token is None
    assert state.op.encrypted_connection is None

    # Existing expiry-settled records may still carry the former local timestamp.
    state.call.last_event_at = _PT_NOW
    late = VoiceProviderEvent(
        event="call_ended",
        event_at=_PT_NOW - timedelta(seconds=11),
        duration=Decimal("175"),
    )
    await _reconcile(AsyncMock(), svc, state.ent, state.session, state.call, late)
    assert (late.status, late.reason) == ("processed", "received_after_expiry_settlement")
    assert state.ent.consumed_seconds == 180
    assert len(state.ledger) == 2


@pytest.mark.asyncio
async def test_unexpired_awaiting_usage_is_not_settled_before_signed_receipt_window():
    owner = uuid.uuid4()
    settings = _settings(owner)
    svc, state = _fake_db_service(settings, owner, provider=object())
    state.op.phase = "awaiting_usage"
    state.op.end_requested = True
    state.op.encrypted_token = "encrypted"

    assert await svc.settle_expired(owner, state.session.id) is False
    assert state.session.state == "reserved"
    assert state.ent.reserved_seconds == 300
    assert state.ledger == []


@pytest.mark.asyncio
async def test_expired_start_unknown_settles_full_reservation():
    owner = uuid.uuid4()
    settings = _settings(owner)
    svc, state = _fake_db_service(settings, owner, provider=object())
    state.session.expires_at = _PT_NOW - timedelta(seconds=1)
    state.op.phase = "start_unknown"

    assert await svc.settle_expired(owner, state.session.id) is True
    assert state.session.state == "ended"
    assert state.session.consumed_seconds == 300
    assert state.ent.reserved_seconds == 0
    assert state.ent.consumed_seconds == 300
    assert [(e.entry_type, e.seconds) for e in state.ledger] == [
        ("settlement", 300),
        ("release", 0),
    ]


@pytest.mark.asyncio
async def test_expired_connected_session_is_left_for_advance():
    owner = uuid.uuid4()
    settings = _settings(owner)
    svc, state = _fake_db_service(settings, owner, provider=object())
    state.session.expires_at = _PT_NOW - timedelta(seconds=1)
    state.op.phase = "connected"

    assert await svc.settle_expired(owner, state.session.id) is False
    assert state.session.state == "reserved"
    assert state.ent.reserved_seconds == 300
    assert state.ledger == []


def test_voice_development_connect_advances_created_phase_before_connect(monkeypatch):
    owner = uuid.uuid4()
    session_id = uuid.uuid4()
    calls = []

    class StubService:
        def gate(self, _owner):
            pass

        async def view(self, _owner, _sid, *, material=False):
            calls.append(("view", material))
            if not material:
                return {"phase": "created"}
            return {
                "session_id": str(session_id),
                "phase": "connected",
                "state": "reserved",
                "room_name": "synthetic_room",
                "allowed": True,
                "synthetic": True,
                "reserved_seconds": 300,
                "consumed_seconds": 0,
                "expires_at": datetime.now(UTC).isoformat(),
                "end_requested": False,
                "url": "wss://livekit.vaanivoice.ai",
                "token": "synthetic.lk.token.long",
            }

        async def advance(self, _owner, _sid, *, connect=False):
            calls.append(("advance", connect))

    monkeypatch.setattr(dev_api, "service", lambda: StubService())
    app = FastAPI()
    app.include_router(dev_api.router)
    app.dependency_overrides[require_authenticated_user_id] = lambda: owner
    res = TestClient(app).post(f"/voice/development/sessions/{session_id}/connect")
    assert res.status_code == 200
    assert calls == [
        ("view", False),
        ("advance", False),
        ("advance", True),
        ("view", True),
    ]


@pytest.mark.asyncio
async def test_process_events_reconciles_synthetic_transport_probe_and_closes_managed_op():
    owner = uuid.uuid4()
    settings = _settings(owner)
    now = datetime(2026, 12, 8, 12, 0, 0, tzinfo=UTC)
    probe_event = VoiceProviderEvent(
        id=uuid.uuid4(),
        digest="b" * 64,
        event="synthetic_transport_probe",
        room="synthetic_transport_probe_1234",
        event_at=now,
        duration=None,
        status="unmatched",
        reason="unknown_call",
    )
    unknown_event = VoiceProviderEvent(
        id=uuid.uuid4(),
        digest="c" * 64,
        event="call_ended",
        room="unknown_real_room",
        event_at=now,
        duration=Decimal("5.000"),
        status="received",
        reason=None,
    )
    events_by_id = {probe_event.id: probe_event, unknown_event.id: unknown_event}

    class DiscoveryDB:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            pass

        async def execute(self, _stmt):
            return SimpleNamespace(
                all=lambda: [
                    (probe_event.id, probe_event.room),
                    (unknown_event.id, unknown_event.room),
                ]
            )

    class EventDB:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            pass

        async def scalar(self, _stmt):
            return None

        async def get(self, model, key, **_kwargs):
            if model is VoiceProviderEvent:
                return events_by_id.get(key)
            return None

        async def commit(self):
            pass

    dbs = [DiscoveryDB(), EventDB(), EventDB()]
    count = await process_events(lambda: dbs.pop(0), settings)
    assert count == 2
    assert probe_event.status == "processed"
    assert probe_event.reason == "synthetic_transport_probe"
    assert unknown_event.status == "unmatched"
    assert unknown_event.reason == "unknown_call"


@pytest.mark.asyncio
async def test_byol_connecting_race_permits_handshake_and_withholds_report_until_connected(
    monkeypatch,
):
    from app.voice import byol as byol_mod

    owner = uuid.uuid4()
    settings = _settings(owner)
    now = datetime(2026, 12, 8, 12, 0, 0, tzinfo=UTC)
    session = SimpleNamespace(
        id=uuid.uuid4(),
        user_id=owner,
        provider="vaani",
        source_mode="synthetic-vaani",
        case_session_id=None,
        state="reserved",
        expires_at=now + timedelta(minutes=5),
    )
    call = SimpleNamespace(
        session_id=session.id,
        room="synthetic_room",
        agent_id=AGENT,
        synthetic=True,
        phase="ready",
        byol_connection_id=None,
        byol_lease_until=None,
        last_response_id=0,
    )
    op = SimpleNamespace(session_id=session.id, phase="connecting", end_requested=False)
    ent = SimpleNamespace(user_id=owner, provider="test", status="active")

    class FakeDB:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            pass

        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM voice_sessions" in sql and "JOIN voice_provider_calls" in sql:
                return owner if "voice_sessions.id" not in sql else session
            if "FROM voice_provider_calls" in sql:
                return call
            return session

        async def get(self, model, _key, **_kwargs):
            if model is VoiceManagedOperation:
                return op
            return None

        async def commit(self):
            pass

    monkeypatch.setattr(byol_mod, "eligible", AsyncMock(return_value=True))
    monkeypatch.setattr(
        byol_mod.VoiceSessionService,
        "lock_entitlement",
        AsyncMock(return_value=ent),
    )
    monkeypatch.setattr(byol_mod.VoiceSessionService, "now", AsyncMock(return_value=now))

    conn_id = uuid.uuid4()
    # Handshake (response_id=None) during phase="connecting" succeeds!
    await authorize_connection(lambda: FakeDB(), settings, "synthetic_room", conn_id)
    assert call.byol_connection_id == conn_id

    # A direct response_id claim during phase="connecting" is rejected.
    with pytest.raises(BindingDeniedError):
        await authorize_connection(
            lambda: FakeDB(), settings, "synthetic_room", conn_id, response_id=1
        )

    # An end_requested operation during phase="connecting" is rejected even for handshake.
    op.end_requested = True
    call.byol_connection_id = None
    with pytest.raises(BindingDeniedError):
        await authorize_connection(lambda: FakeDB(), settings, "synthetic_room", conn_id)


@pytest.mark.asyncio
async def test_sanjay_byol_grounded_followups_operational_turns_and_agents_compliance(monkeypatch):
    owner = uuid.uuid4()
    settings = _settings(owner)
    # The speech gate independently checks wall-clock citation freshness.
    now = datetime.now(UTC)
    session_id = uuid.uuid4()
    conn_id = uuid.uuid4()
    binding_id = uuid.uuid4()
    advisor_event_id = uuid.uuid4()

    ref = {
        "source_id": "hdfc-optima-secure",
        "pdf_page": 4,
        "clause": "Section 4.2 — Waiting Periods",
        "quote": "Pre-existing disease (PED) waiting period is 36 months of continuous coverage.",
        "url": "https://example.test/optima-secure.pdf",
        "sha256": "a" * 64,
    }
    cit1 = {
        "id": "C1",
        "source": "HDFC ERGO Optima Secure Policy Wording Section 4.2",
        "url": ref["url"],
        "last_verified": "2026-12-01",
        "expires_at": (now + timedelta(hours=2)).isoformat(),
        "references": [ref],
        "applicability_evidence": [ref],
        "condition_evidence": [ref],
    }
    ref2 = {
        **ref,
        "pdf_page": 2,
        "clause": "Section 2.4 — Room Rent",
        "quote": "Single Private A/C Room has no room rent capping under this schedule.",
    }
    cit2 = {
        "id": "C2",
        "source": "HDFC ERGO Optima Secure Policy Wording Section 2.4",
        "url": ref["url"],
        "last_verified": "2026-12-01",
        "expires_at": (now + timedelta(hours=2)).isoformat(),
        "references": [ref2],
        "applicability_evidence": [ref2],
        "condition_evidence": [ref2],
    }
    released_output = {
        "report_status": "reviewed_report_held",
        "sentences": [
            {
                "text": "Pre-existing disease waiting period is 36 months of continuous coverage.",
                "citations": [cit1],
            },
            {
                "text": "Single Private A/C Room has no room rent capping under this schedule.",
                "citations": [cit2],
            },
        ],
    }

    session = SimpleNamespace(
        id=session_id,
        user_id=owner,
        provider="vaani",
        source_mode="synthetic-vaani",
        case_session_id=None,
        state="active",
        expires_at=now + timedelta(minutes=5),
    )
    call = SimpleNamespace(
        session_id=session_id,
        room="synthetic_room",
        agent_id=AGENT,
        synthetic=True,
        phase="active",
        byol_connection_id=conn_id,
        byol_lease_until=now + timedelta(seconds=20),
        last_response_id=1,
    )
    op = SimpleNamespace(session_id=session_id, phase="connected", end_requested=False)
    binding = SimpleNamespace(
        id=binding_id,
        voice_session_id=session_id,
        owner_id=owner,
        issuer=settings.auth_issuer,
        report_digest="d" * 64,
        advisor_event_id=advisor_event_id,
    )
    event = SimpleNamespace(id=advisor_event_id, expires_at=now + timedelta(hours=1))

    svc = VoiceByolEvidenceService(lambda: None, settings)  # type: ignore[arg-type]
    svc.now = AsyncMock(return_value=now)  # type: ignore[method-assign]
    svc._release = AsyncMock(return_value={"output": released_output})  # type: ignore[method-assign]

    class FakeDB:
        async def scalar(self, stmt):
            sql = str(stmt)
            if "voice_case_bindings" in sql:
                return binding
            return SimpleNamespace(id=uuid.uuid4())

        async def get(self, model, _key):
            if model is AdvisorDecision:
                return event
            return None

    db = FakeDB()

    # 1. Grounded topic follow-up selects ONLY matching sentence + preserves source & last_verified
    waiting_turn = ByolTurn(
        interaction_type="response_required",
        response_id=2,
        call_id="synthetic_room",
        transcript=[{"role": "user", "content": "What is the waiting period in my report?"}],
    )
    row_report = SimpleNamespace(
        id=uuid.uuid4(),
        session_id=session_id,
        owner_id=owner,
        connection_id=conn_id,
        response_id=2,
        request_digest="e" * 64,
        intent="report",
        answer_kind=None,
    )
    ans = await svc._released_answer(db, row_report, session, call, op, turn=waiting_turn)  # type: ignore[arg-type]
    assert "Sanjay, Assurely's AI insurance guide" in ans.content
    assert "36 months of continuous coverage" in ans.content
    assert "Single Private A/C Room" not in ans.content
    assert "Source: HDFC ERGO Optima Secure Policy Wording Section 4.2." in ans.content
    assert "Last verified: 2026-12-01." in ans.content
    assert not check_ranking_language(ans.content)
    assert not check_unlicensed_advice(ans.content)
    assert ans.sentence_indices == (0,)

    # Simulate authorize_send fresh re-check using sentence_indices from PreparedAnswer
    fresh = await svc._released_answer(
        db,
        row_report,
        session,
        call,
        op,  # type: ignore[arg-type]
        sentence_indices=ans.sentence_indices,
        include_clause_refs=ans.include_clause_refs,
    )
    assert fresh.content == ans.content
    assert fresh.source_digest == ans.source_digest

    # 2. Uncovered topic returns grounded unavailability without hallucinating numbers
    dental_turn = ByolTurn(
        interaction_type="response_required",
        response_id=3,
        call_id="synthetic_room",
        transcript=[{"role": "user", "content": "What is the co-pay in my report?"}],
    )
    ans_missing = await svc._released_answer(db, row_report, session, call, op, turn=dental_turn)  # type: ignore[arg-type]
    assert ans_missing.sentence_indices == ()
    assert "does not include a verified clause for that topic" in ans_missing.content
    assert "2026-12-01" in ans_missing.content
    assert not check_ranking_language(ans_missing.content)

    # 3. Sources question reads clause + pdf_page + last_verified
    sources_turn = ByolTurn(
        interaction_type="response_required",
        response_id=4,
        call_id="synthetic_room",
        transcript=[{"role": "user", "content": "What are the sources and verification dates?"}],
    )
    ans_sources = await svc._released_answer(db, row_report, session, call, op, turn=sources_turn)  # type: ignore[arg-type]
    assert "Clause: Section 4.2 — Waiting Periods, page 4." in ans_sources.content
    assert "Clause: Section 2.4 — Room Rent, page 2." in ans_sources.content

    # 4. Connecting phase withholds factual report cleanly to SAFE_RESPONSE
    op_connecting = SimpleNamespace(session_id=session_id, phase="connecting", end_requested=False)
    ans_conn = await svc._answer(db, row_report, session, call, op_connecting, turn=waiting_turn)  # type: ignore[arg-type]
    assert ans_conn.content == SAFE_RESPONSE
    assert ans_conn.binding_id is None

    # 5. Operational turns (greeting, upload, Hindi, audio, human review) stay compliant
    for text_msg, expected_frag in [
        ("Hello Sanjay, who are you?", "not an insurer or licensed human advisor"),
        ("Can I talk to a human advisor?", "handoff page without using voice minutes"),
        ("Thank you, goodbye", "select End whenever you are ready"),
        ("How do I upload my policy?", "schedule PDFs"),
        ("policy kaise upload karu", "do not read private identifiers"),
        ("Can you hear me?", "audio is reaching you too"),
        ("Hello. Guarantee my claim", SAFE_RESPONSE),
        ("my policy number is 123456", SAFE_RESPONSE),
        ("how do i upload my policy and approve it", SAFE_RESPONSE),
    ]:
        op_turn = ByolTurn(
            interaction_type="response_required",
            response_id=5,
            call_id="synthetic_room",
            transcript=[{"role": "user", "content": text_msg}],
        )
        row_op = SimpleNamespace(
            id=uuid.uuid4(),
            session_id=session_id,
            owner_id=owner,
            connection_id=conn_id,
            response_id=5,
            request_digest="f" * 64,
            intent="unsupported",
            answer_kind=None,
        )
        ans_op = await svc._released_answer(db, row_op, session, call, op, turn=op_turn)  # type: ignore[arg-type]
        assert expected_frag in ans_op.content
        assert ans_op.binding_id is None
        assert not check_ranking_language(ans_op.content)
        assert not check_unlicensed_advice(ans_op.content)
