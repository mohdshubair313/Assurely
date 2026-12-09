"""Bounded recovery contract. PostgreSQL remains the source of authority."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.models.db.voice import VoiceSession
from app.models.db.voice_lifecycle import VoiceManagedOperation
from app.voice.deadlines import mark_expired_provider_calls
from app.voice.events import process_events
from app.voice.managed import recover_managed
from app.voice.recovery import recover_once
from app.voice.service import OPEN_STATES, VoiceSessionService


def utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


async def recover_session(
    factory: async_sessionmaker[AsyncSession], settings: Settings, target: uuid.UUID
) -> dict[str, int | None]:
    # No retry-all wrapper: managed operations retain uncertain external effects.
    await recover_once(factory, settings, target=target)
    await process_events(factory, settings, target=target)
    await mark_expired_provider_calls(factory, settings, target=target)
    await recover_managed(factory, settings, target=target)
    async with factory() as db:
        session = await db.get(VoiceSession, target)
        operation = await db.get(VoiceManagedOperation, target)
        if not session or (session.state not in OPEN_STATES
                           and (not operation or operation.phase == "ended")):
            return {"next_at": None}
        now = utc(await VoiceSessionService(factory, settings).now(db))
        # Timers are hints, never authorization or proof of provider termination.
        dates = [utc(session.expires_at)]
        if session.provider == "mock":
            dates.append(utc(session.recovery_after))
        if operation and operation.lease_until:
            dates.append(utc(operation.lease_until))
        elif operation and operation.phase in ("pending_create", "created", "binding"):
            dates.append(now + timedelta(seconds=1))
        due = min(dates)
        if due <= now:
            due = now + timedelta(seconds=30)
        return {"next_at": int(due.timestamp() * 1000)}


async def discover(
    factory: async_sessionmaker[AsyncSession], settings: Settings, after: uuid.UUID | None
) -> dict[str, list[str] | str | None]:
    # Keyset pagination avoids starving sessions after the first batch.
    async with factory() as db:
        rows = (await db.scalars(
            select(VoiceSession.id)
            .outerjoin(VoiceManagedOperation,
                       VoiceManagedOperation.session_id == VoiceSession.id)
            .where(or_(VoiceSession.state.in_(OPEN_STATES),
                       VoiceManagedOperation.phase != "ended"),
                   VoiceSession.id > after if after else true())
            .order_by(VoiceSession.id).limit(21)
        )).all()
    # Unmatched events and retention are global bounded maintenance duties.
    await process_events(factory, settings)
    from app.voice.recaps import prune_recaps

    await prune_recaps(factory, limit=100)
    return {"sessions": [str(key) for key in rows[:20]],
            "cursor": str(rows[19]) if len(rows) > 20 else None}
