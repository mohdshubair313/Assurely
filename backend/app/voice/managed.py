"""Durable synthetic managed calls. Unknown external effects retain reservations.

Locks: entitlement -> session -> provider binding -> managed operation. Network I/O
always happens after committing the operation intent and releasing these locks.
A reservation for an uncertain effect is settled only at provider expiry
(see ``settle_expired``): before that the signed ``call_ended`` receipt may
still arrive with the exact duration, and after it the provider token is
dead so no media can still be running.
"""

from __future__ import annotations

import json
import logging
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any
from urllib.parse import urlsplit

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException
from pydantic import SecretStr
from sqlalchemy import and_, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.consent import VOICE_CONSENT_VERSION
from app.models.db.auth_identity import AuthIdentity
from app.models.db.consent_record import ConsentRecord
from app.models.db.voice import VoiceEntitlement, VoiceOperation, VoiceSession
from app.models.db.voice_lifecycle import VoiceFundingAllocation, VoiceManagedOperation
from app.models.db.voice_provider import VoiceProviderCall
from app.voice.managed_provider import ManagedVaaniProvider
from app.voice.service import OPEN_STATES, VoiceSessionService, request_digest
from app.voice.vaani import VaaniError

logger = logging.getLogger(__name__)

# Phases whose provider effect is finished or unknowable; once the session
# expiry has passed, the provider token is dead and settlement cannot
# fabricate provider usage beyond the recorded reservation bounds.
EXPIRY_SETTLE_PHASES = ("awaiting_usage", "start_unknown", "termination_unknown")


def _error_category(exc: Exception) -> str:
    if isinstance(exc, VaaniError):
        base = f"vaani_{exc.category}"
        if exc.status_code is not None:
            base = f"{base}_{exc.status_code}"
        return base[:80]
    return f"internal_{type(exc).__name__}"[:80]


def _confirmed_non_creation(exc: Exception) -> bool:
    return isinstance(exc, VaaniError) and (
        exc.status_code in (400, 401, 402, 403, 404, 422, 429)
        or exc.category
        in (
            "duration_contract",
            "missing_agent",
            "authentication",
            "insufficient_balance",
            "provider_validation",
            "rate_limited",
        )
    )


def _as_utc(value: datetime) -> datetime:
    """Normalize naive UTC test values to aware UTC for comparisons."""
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def same_lease(current: datetime | None, claimed: datetime | None) -> bool:
    """Compare the committed attempt, including SQLite's naive UTC test values."""
    if current is None or claimed is None:
        return False
    return _as_utc(current) == _as_utc(claimed)


class ManagedVoiceService(VoiceSessionService):
    def __init__(
        self,
        factory: async_sessionmaker[AsyncSession],
        settings: Settings,
        provider: ManagedVaaniProvider | None = None,
    ) -> None:
        super().__init__(factory, settings)
        self.provider = provider or ManagedVaaniProvider(settings)

    def cipher(self) -> Fernet:
        try:
            return Fernet(self.settings.voice_token_encryption_key.get_secret_value().encode())
        except (ValueError, TypeError):
            raise HTTPException(503, "Voice credential encryption is unavailable.") from None

    def gate(self, owner: uuid.UUID) -> None:
        cfg = self.settings
        if not (
            cfg.voice_development_enabled
            and cfg.environment in ("development", "staging")
            and cfg.vaani_dispatch_enabled
            and cfg.vaani_byol_enabled
            and cfg.vaani_ingress_enabled
            and cfg.vaani_dev_agent_reviewed
            and self.test_access(owner)
        ):
            raise HTTPException(503, "Synthetic development audio is unavailable.")
        self.cipher()
        try:
            uuid.UUID(cfg.vaani_agent_id)
            origin = urlsplit(cfg.vaani_staging_base_url)
            if (
                not cfg.vaani_api_key.get_secret_value()
                or len(cfg.vaani_byol_token.get_secret_value()) < 32
                or len(cfg.vaani_webhook_secret.get_secret_value()) < 32
                or origin.scheme != "https"
                or not origin.hostname
                or origin.username
                or origin.password
                or origin.query
                or origin.fragment
                or origin.path not in ("", "/")
            ):
                raise ValueError()
        except ValueError:
            raise HTTPException(503, "Development provider configuration is incomplete.") from None

    async def consent(self, db: AsyncSession, owner: uuid.UUID) -> bool:
        scopes = set(
            (
                await db.scalars(
                    select(ConsentRecord.scope).where(
                        ConsentRecord.user_id == owner,
                        ConsentRecord.revoked_at.is_(None),
                        ConsentRecord.purpose_version == VOICE_CONSENT_VERSION,
                    )
                )
            ).all()
        )
        identity = await db.scalar(
            select(AuthIdentity.id).where(
                AuthIdentity.user_id == owner,
                AuthIdentity.issuer == self.settings.auth_issuer,
                AuthIdentity.provider == "clerk",
                AuthIdentity.disabled.is_(False),
            )
        )
        return bool(identity and {"voice_microphone", "voice_vendor_processing"} <= scopes)

    async def reserve(self, owner: uuid.UUID, key: uuid.UUID) -> tuple[VoiceSession, bool]:
        self.gate(owner)
        # An expired uncertain session must not block the single concurrency
        # slot forever when its signed usage receipt never arrives.
        await self._settle_expired_for_owner(owner)
        digest = request_digest({"language": "en", "mode": "managed-synthetic"})
        async with self.factory() as db:
            await self._ensure(db, owner, await self.now(db))
            ent = await self.lock_entitlement(db, owner)
            now = await self.now(db)
            assert ent is not None
            await self.check_balance(db, ent)
            if not await self.consent(db, owner):
                raise HTTPException(
                    403, "Current microphone and vendor processing consent required."
                )
            prior = await self._receipt(db, owner, "start", key, digest)
            if prior:
                return prior, False
            active = await db.scalar(
                select(func.count())
                .select_from(VoiceSession)
                .where(VoiceSession.user_id == owner, VoiceSession.state.in_(OPEN_STATES))
            )
            cap = min(ent.max_call_seconds, self.settings.voice_max_call_seconds)
            if not self.settings.voice_funded_test_enabled:
                # A session may use the remaining allowance when it is smaller
                # than the configured maximum, down to Vaani's minimum TTL.
                cap = min(
                    cap,
                    ent.included_seconds - ent.reserved_seconds - ent.consumed_seconds,
                    int((ent.period_end - now).total_seconds()),
                )
            from app.voice.funding import allocate_period

            funding_id = await allocate_period(db, ent, self.settings, now, cap)
            if (
                ent.provider != "test"
                or ent.status != "active"
                or (funding_id is None and not ent.period_start <= now < ent.period_end)
                or cap < 60
                or ent.included_seconds - ent.reserved_seconds - ent.consumed_seconds < cap
            ):
                raise HTTPException(402, "No sufficient development allowance is available.")
            if (active or 0) >= ent.concurrency_limit:
                raise HTTPException(409, "A voice session is already open.")
            session = VoiceSession(
                id=uuid.uuid4(),
                user_id=owner,
                provider="vaani",
                state="reserved",
                language="en",
                idempotency_key=key,
                request_digest=digest,
                expires_at=now + timedelta(seconds=cap),
                recovery_after=now + timedelta(seconds=45),
                reserved_seconds=cap,
                consumed_seconds=0,
                consent_snapshot={"version": VOICE_CONSENT_VERSION, "synthetic": True},
                source_mode="synthetic-vaani",
                trace_id=uuid.uuid4().hex,
                created_at=now,
            )
            db.add(session)
            await db.flush()
            if funding_id is not None:
                db.add(VoiceFundingAllocation(session_id=session.id, period_id=funding_id))
            ent.reserved_seconds += cap
            self._entry(db, ent, session, "reservation", cap)
            db.add(
                VoiceOperation(
                    user_id=owner,
                    operation="start",
                    request_key=key,
                    request_digest=digest,
                    session_id=session.id,
                )
            )
            db.add(
                VoiceManagedOperation(
                    session_id=session.id, phase="pending_create", end_requested=False
                )
            )
            await self.check_balance(db, ent)
            await db.commit()
            return session, True

    async def locked(
        self, db: AsyncSession, owner: uuid.UUID, session_id: uuid.UUID
    ) -> tuple[VoiceEntitlement, VoiceSession, VoiceProviderCall | None, VoiceManagedOperation]:
        ent = await self.lock_entitlement(db, owner)
        session = await db.scalar(
            select(VoiceSession)
            .where(VoiceSession.id == session_id, VoiceSession.user_id == owner)
            .with_for_update()
        )
        if not session or session.source_mode != "synthetic-vaani":
            raise HTTPException(404, "Development voice session not found.")
        call = await db.scalar(
            select(VoiceProviderCall)
            .where(VoiceProviderCall.session_id == session_id)
            .with_for_update()
        )
        operation = await db.get(VoiceManagedOperation, session_id, with_for_update=True)
        if not ent or not operation:
            raise HTTPException(503, "Voice operation requires reconciliation.")
        await self.check_balance(db, ent)
        return ent, session, call, operation

    async def view(
        self, owner: uuid.UUID, session_id: uuid.UUID, *, material: bool = False
    ) -> dict[str, Any]:
        async with self.factory() as db:
            _, session, call, op = await self.locked(db, owner, session_id)
            now = await self.now(db)
            allowed = bool(
                self.settings.voice_development_enabled
                and self.settings.vaani_byol_enabled
                and self.settings.vaani_dev_agent_reviewed
                and self.test_access(owner)
                and session.state in OPEN_STATES
                and session.expires_at > now
                and not op.end_requested
                and op.phase == "connected"
                and call
                and call.phase in ("ready", "active")
                and await self.consent(db, owner)
            )
            result = {
                "session_id": str(session.id),
                "phase": op.phase,
                "state": session.state,
                "room_name": call.room if call else None,
                "allowed": allowed,
                "synthetic": True,
                "reserved_seconds": session.reserved_seconds,
                "consumed_seconds": session.consumed_seconds,
                "expires_at": min(session.expires_at, now + timedelta(seconds=60)).isoformat(),
                "end_requested": op.end_requested,
                "error_category": op.error_category,
            }
            if material:
                if not allowed or not op.encrypted_connection:
                    reason = (
                        f"{op.phase}: {op.error_category}" if op.error_category else op.phase
                    )
                    raise HTTPException(
                        409,
                        f"Audio connection is not available ({reason}); inspect session status.",
                    )
                try:
                    connection = json.loads(self.cipher().decrypt(op.encrypted_connection.encode()))
                except (InvalidToken, ValueError):
                    raise HTTPException(503, "Voice credential recovery is unavailable.") from None
                result.update(url=connection["lk_url"], token=connection["lk_token"])
            return result

    async def request_end(self, owner: uuid.UUID, session_id: uuid.UUID) -> dict[str, Any]:
        async with self.factory() as db:
            _, session, call, op = await self.locked(db, owner, session_id)
            op.end_requested = True
            if call and session.state in OPEN_STATES:
                call.phase = "termination_required"
            await db.commit()
        return await self.view(owner, session_id)

    async def advance(
        self, owner: uuid.UUID, session_id: uuid.UUID, *, connect: bool = False
    ) -> None:
        """Claim exactly one durable external operation. No unknown create/connect redispatch."""
        async with self.factory() as db:
            ent, session, call, op = await self.locked(db, owner, session_id)
            now = await self.now(db)
            if session.state not in OPEN_STATES:
                # Trusted signed events settle usage; discard recoverable media credentials.
                op.encrypted_connection = op.encrypted_token = None
                op.phase = "ended"
                await db.commit()
                return
            if op.lease_until and op.lease_until > now:
                return
            if op.phase in ("creating", "connecting"):
                op.phase = "start_unknown"
                op.error_category = "interrupted_operation"
            if op.phase == "binding":
                op.phase = "created"  # A status read is safe to resume after its lease expires.
            if session.expires_at <= now or not await self.consent(db, owner):
                op.end_requested = True
            if (
                not self.settings.voice_development_enabled
                or not self.settings.vaani_byol_enabled
                or not self.settings.vaani_dev_agent_reviewed
                or not self.test_access(owner)
            ):
                op.end_requested = True
            if call and call.phase in ("termination_required", "reconciling"):
                op.end_requested = True
            if op.end_requested:
                if op.phase == "pending_create":
                    # No external intent has been claimed, so no call can exist.
                    ent.reserved_seconds -= session.reserved_seconds
                    session.state, session.ended_at = "failed", now
                    self._entry(db, ent, session, "settlement", 0)
                    self._entry(db, ent, session, "release", session.reserved_seconds)
                    op.phase = "ended"
                    await self.check_balance(db, ent)
                    await db.commit()
                    return
                if not op.encrypted_token or op.phase == "awaiting_usage":
                    op.lease_until = None
                    await db.commit()
                    return
                action = "terminating"
                if call:
                    call.phase = "termination_required"
            elif op.phase == "pending_create":
                self.gate(owner)
                action = "creating"
            elif op.phase == "created":
                action = "binding"
            elif op.phase == "ready" and connect:
                self.gate(owner)
                action = "connecting"
            else:
                await db.commit()
                return
            op.phase, op.lease_until = action, now + timedelta(seconds=45)
            claimed_lease = op.lease_until
            encrypted = op.encrypted_token
            cap = int((session.expires_at - now).total_seconds())
            if action == "creating" and (
                session.expires_at <= now or session.reserved_seconds < 60
            ):
                op.phase, op.end_requested, op.lease_until = "pending_create", True, None
                await db.commit()
                return
            await db.commit()
        # Unknown outcomes retain the committed reservation and operation receipt.
        try:
            from app.voice.managed_provider import (
                ManagedConnection,
                ManagedSession,
                ManagedStatus,
            )

            created: ManagedSession | None = None
            status_result: ManagedStatus | None = None
            connection_result: ManagedConnection | None = None
            terminated: ManagedStatus | None = None
            token = (
                SecretStr(self.cipher().decrypt(encrypted.encode()).decode()) if encrypted else None
            )
            if action == "creating":
                # Provider TTL starts at creation, while our local deadline starts at reservation.
                # Preserve that deadline and allow the provider's minimum for a 60-second test.
                created = await self.provider.create(session_id, max(60, min(cap, 1800)))
            elif action == "binding":
                assert token is not None
                status_result = await self.provider.status(token)
            elif action == "connecting":
                assert token is not None
                connection_result = await self.provider.connect(token)
            else:
                assert token is not None
                terminated = await self.provider.terminate(token)
            async with self.factory() as db:
                _, session, call, op = await self.locked(db, owner, session_id)
                if op.phase != action or not same_lease(op.lease_until, claimed_lease):
                    return
                if session.state not in OPEN_STATES:
                    op.encrypted_token = op.encrypted_connection = None
                    op.phase, op.lease_until = "ended", None
                    await db.commit()
                    return
                if created is not None:
                    op.encrypted_token = (
                        self.cipher()
                        .encrypt(created.session_token.get_secret_value().encode())
                        .decode()
                    )
                    # Provider expiry is an upper bound, never a reason to extend reservation.
                    session.expires_at = min(session.expires_at, created.expires_at)
                    op.phase = "created"
                elif status_result is not None:
                    if status_result.status not in ("created", "agent_ready"):
                        raise VaaniError("unexpected_managed_state")
                    if call is None:
                        db.add(
                            VoiceProviderCall(
                                session_id=session_id,
                                room=status_result.room_name,
                                agent_id=status_result.agent_id,
                                synthetic=True,
                                phase="ready",
                                last_response_id=0,
                            )
                        )
                        session.provider_call_id = session.room_id = status_result.room_name
                    elif call.room != status_result.room_name:
                        raise VaaniError("room_mismatch")
                    op.phase = "ready"
                elif connection_result is not None:
                    if not call or call.room != connection_result.room_name:
                        raise VaaniError("room_mismatch")
                    op.encrypted_connection = (
                        self.cipher()
                        .encrypt(
                            json.dumps(
                                {
                                    "lk_url": connection_result.lk_url,
                                    "lk_token": connection_result.lk_token.get_secret_value(),
                                }
                            ).encode()
                        )
                        .decode()
                    )
                    op.phase = "connected"
                else:
                    assert terminated is not None
                    if call and terminated.room_name != call.room:
                        raise VaaniError("room_mismatch")
                    op.phase = "awaiting_usage"
                    op.encrypted_connection = None
                op.lease_until = None
                op.updated_at = await self.now(db)
                await db.commit()
        except Exception as exc:
            # No exception bodies/URLs/tokens are logged or returned.
            err_cat = _error_category(exc)
            logger.warning(
                "Managed voice action=%s failed session=%s category=%s",
                action,
                session_id,
                err_cat,
            )
            async with self.factory() as db:
                ent, session, call, op = await self.locked(db, owner, session_id)
                if op.phase == action and same_lease(op.lease_until, claimed_lease):
                    now = await self.now(db)
                    if (
                        action == "creating"
                        and _confirmed_non_creation(exc)
                        and session.state in OPEN_STATES
                        and not op.encrypted_token
                        and call is None
                    ):
                        ent.reserved_seconds -= session.reserved_seconds
                        session.state = "failed"
                        session.error_category = err_cat
                        session.ended_at = now
                        self._entry(db, ent, session, "settlement", 0)
                        self._entry(db, ent, session, "release", session.reserved_seconds)
                        op.phase = "ended"
                        op.error_category = err_cat
                        op.lease_until = None
                        op.updated_at = now
                        await self.check_balance(db, ent)
                        await db.commit()
                        return
                    if (
                        action == "terminating"
                        and isinstance(exc, VaaniError)
                        and exc.status_code == 410
                    ):
                        op.phase = "awaiting_usage"
                        op.encrypted_connection = None
                        op.error_category = err_cat
                        op.lease_until = None
                        op.updated_at = now
                    else:
                        op.phase = (
                            "start_unknown"
                            if action in ("creating", "connecting")
                            else ("created" if action == "binding" else "termination_unknown")
                        )
                        if (
                            action == "connecting"
                            and isinstance(exc, VaaniError)
                            and exc.status_code == 410
                        ):
                            op.end_requested = True
                        op.error_category = err_cat
                        op.lease_until = now + timedelta(seconds=30)
                        op.updated_at = now
                    await db.commit()

    async def settle_expired(self, owner: uuid.UUID, session_id: uuid.UUID) -> bool:
        """Settle an uncertain session after its application deadline.

        Only phases in ``EXPIRY_SETTLE_PHASES`` are eligible, rechecked under
        entitlement -> session -> binding -> operation locks. ``awaiting_usage``
        means the provider already confirmed termination, so consumed seconds
        are bounded by the elapsed time to that confirmation — never zero and
        never above the reservation. Uncertain create/terminate outcomes
        charge the full reservation. A signed ``call_ended`` arriving later
        cannot double-settle: the session is no longer open.
        """
        async with self.factory() as db:
            ent, session, call, op = await self.locked(db, owner, session_id)
            now = await self.now(db)
            expires = _as_utc(session.expires_at)
            if (
                session.state not in OPEN_STATES
                or op.phase not in EXPIRY_SETTLE_PHASES
                or expires > now
            ):
                return False
            if op.phase == "awaiting_usage":
                bound = min(
                    _as_utc(op.updated_at) if op.updated_at is not None else expires, expires
                )
                used = min(
                    session.reserved_seconds,
                    max(0, int((bound - _as_utc(session.created_at)).total_seconds())),
                )
            else:
                used = session.reserved_seconds
            ent.reserved_seconds -= session.reserved_seconds
            ent.consumed_seconds += used
            ent.updated_at = now
            session.state = "ended"
            session.consumed_seconds = used
            session.error_category = "provider_expiry_settlement"
            session.ended_at = session.expires_at
            if call is not None:
                call.phase = "ended"
                call.byol_connection_id = None
                call.byol_lease_until = None
            op.phase = "ended"
            op.end_requested = True
            op.encrypted_token = None
            op.encrypted_connection = None
            op.lease_until = None
            op.error_category = "provider_expiry_settlement"
            op.updated_at = now
            self._entry(db, ent, session, "settlement", used)
            self._entry(db, ent, session, "release", session.reserved_seconds - used)
            await self.check_balance(db, ent)
            await db.commit()
            return True

    async def _settle_expired_for_owner(self, owner: uuid.UUID) -> None:
        """Hint expired-settleable sessions for this owner, then settle each under lock."""
        async with self.factory() as db:
            now = await self.now(db)
            ids = (
                await db.scalars(
                    select(VoiceSession.id)
                    .join(
                        VoiceManagedOperation,
                        VoiceManagedOperation.session_id == VoiceSession.id,
                    )
                    .where(
                        VoiceSession.user_id == owner,
                        VoiceSession.state.in_(OPEN_STATES),
                        VoiceManagedOperation.phase.in_(EXPIRY_SETTLE_PHASES),
                        VoiceSession.expires_at <= now,
                    )
                    .order_by(VoiceSession.id)
                )
            ).all()
        for session_id in ids:
            try:
                await self.settle_expired(owner, session_id)
            except HTTPException as exc:
                if exc.status_code != 404:
                    raise

    async def operator_reconcile(
        self,
        owner: uuid.UUID,
        session_id: uuid.UUID,
        consumed_seconds: int,
        reason: str,
    ) -> dict[str, Any]:
        """Explicitly reconcile an uncertain managed session without auto-fabricating usage."""
        clean_reason = " ".join(reason.strip().split())[:80]
        if not clean_reason:
            raise HTTPException(422, "A reconciliation reason is required.")
        async with self.factory() as db:
            ent, session, call, op = await self.locked(db, owner, session_id)
            if session.state not in OPEN_STATES:
                raise HTTPException(409, "Voice session is already settled.")
            if op.phase not in ("awaiting_usage", "start_unknown", "termination_unknown"):
                raise HTTPException(409, "Session is not awaiting operator reconciliation.")
            if not 0 <= consumed_seconds <= session.reserved_seconds:
                raise HTTPException(422, "Consumed seconds must be within the session reservation.")
            now = await self.now(db)
            ent.reserved_seconds -= session.reserved_seconds
            ent.consumed_seconds += consumed_seconds
            ent.updated_at = now
            session.state = "ended"
            session.consumed_seconds = consumed_seconds
            session.error_category = clean_reason
            session.ended_at = now
            if call is not None:
                call.phase = "ended"
                call.measured_seconds = Decimal(consumed_seconds)
                call.last_event_at = max(call.last_event_at or now, now)
                call.byol_connection_id = None
                call.byol_lease_until = None
            op.phase = "ended"
            op.end_requested = True
            op.encrypted_token = None
            op.encrypted_connection = None
            op.lease_until = None
            op.error_category = clean_reason
            op.updated_at = now
            self._entry(db, ent, session, "settlement", consumed_seconds)
            self._entry(db, ent, session, "release", session.reserved_seconds - consumed_seconds)
            await self.check_balance(db, ent)
            await db.commit()
        return await self.view(owner, session_id)


async def recover_managed(
    factory: async_sessionmaker[AsyncSession], settings: Settings,
    *, target: uuid.UUID | None = None,
) -> int:
    """Restarts preserve unknown operations. Never infer zero usage from an ended token."""
    service = ManagedVoiceService(factory, settings)
    async with factory() as db:
        # Compatibility with the still-running 013 application during an additive rollout.
        if not await db.scalar(text("SELECT to_regclass('voice_managed_operations')")):
            return 0
        now = await service.now(db)
        where_clauses = [VoiceManagedOperation.phase != "ended"]
        if target is not None:
            where_clauses.append(VoiceSession.id == target)
        else:
            where_clauses.append(
                or_(
                    VoiceSession.state.notin_(OPEN_STATES),
                    VoiceManagedOperation.phase.notin_(("awaiting_usage", "start_unknown")),
                    and_(
                        VoiceManagedOperation.phase == "start_unknown",
                        VoiceManagedOperation.end_requested.is_(True),
                        VoiceManagedOperation.encrypted_token.is_not(None),
                    ),
                    and_(
                        VoiceManagedOperation.phase.in_(EXPIRY_SETTLE_PHASES),
                        VoiceSession.expires_at <= now,
                    ),
                )
            )
        hints = (
            await db.execute(
                select(VoiceSession.id, VoiceSession.user_id)
                .join(VoiceManagedOperation, VoiceManagedOperation.session_id == VoiceSession.id)
                .where(*where_clauses)
                .order_by(VoiceManagedOperation.updated_at)
                .limit(100)
            )
        ).all()
    for session_id, owner in hints:
        try:
            await service.advance(owner, session_id)
        except HTTPException as exc:
            if exc.status_code not in (404, 409):
                raise
        # advance() never settles uncertain usage; expiry settlement is the
        # separate, lock-rechecked step that frees the concurrency slot.
        try:
            await service.settle_expired(owner, session_id)
        except HTTPException as exc:
            if exc.status_code not in (404, 409):
                raise
    if target is None:
        from app.voice.recaps import prune_recaps

        await prune_recaps(factory)
    return len(hints)
