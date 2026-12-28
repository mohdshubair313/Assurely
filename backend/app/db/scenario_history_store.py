"""Transactional owner-scoped storage for fictional claim-cost explorer scenarios.

Lock order matches ``POST /v1/consent`` revocation:
``User`` -> ``ScenarioHistoryHead (FOR UPDATE)`` -> ``ConsentRecord`` / rows.
"""
from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, cast

from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.consent import SCENARIO_HISTORY_CONSENT_VERSION
from app.models.db.consent_record import ConsentRecord
from app.models.db.scenario_history import (
    ScenarioHistoryHead,
    ScenarioMutationReceipt,
    ScenarioSnapshot,
)
from app.models.db.user import User
from app.ops.scenario_history import (
    Consent,
    Delete,
    Entry,
    HistoryError,
    HistoryState,
    Receipt,
    SavedScenario,
    Upsert,
    decide_mutation,
    read_history,
)

RETENTION_DAYS = 90
RECEIPT_TTL_DAYS = 7


def _utcnow() -> datetime:
    return datetime.now(UTC)


async def tables_available(db: AsyncSession) -> bool:
    return (
        await db.scalar(
            text(
                "SELECT bool_and(to_regclass(name) IS NOT NULL) "
                "FROM unnest(CAST(:names AS text[])) AS req(name)"
            ),
            {
                "names": [
                    "scenario_history_heads",
                    "scenario_snapshots",
                    "scenario_mutation_receipts",
                ]
            },
        )
        is True
    )


async def lock_head(db: AsyncSession, owner_id: uuid.UUID, now: datetime) -> ScenarioHistoryHead:
    """Create owner + history head if missing, then lock head FOR UPDATE."""
    await db.execute(
        insert(User)
        .values(id=owner_id, role="customer")
        .on_conflict_do_nothing(index_elements=[User.id])
    )
    await db.execute(
        insert(ScenarioHistoryHead)
        .values(owner_id=owner_id, revision=0, updated_at=now)
        .on_conflict_do_nothing(index_elements=[ScenarioHistoryHead.owner_id])
    )
    head = await db.scalar(
        select(ScenarioHistoryHead)
        .where(ScenarioHistoryHead.owner_id == owner_id)
        .with_for_update()
    )
    if head is None:
        raise HistoryError("storage_unavailable")
    return head


async def purge_owner_expired(db: AsyncSession, owner_id: uuid.UUID, now: datetime) -> None:
    await db.execute(
        delete(ScenarioSnapshot).where(
            ScenarioSnapshot.owner_id == owner_id,
            ScenarioSnapshot.expires_at <= now,
        )
    )
    await db.execute(
        delete(ScenarioMutationReceipt).where(
            ScenarioMutationReceipt.owner_id == owner_id,
            ScenarioMutationReceipt.expires_at <= now,
        )
    )


async def purge_expired_scenario_history(
    db: AsyncSession, now: datetime | None = None
) -> dict[str, int]:
    """Bounded ops cleanup helper for expired snapshots and mutation receipts."""
    cutoff = now or _utcnow()
    snap_result = cast(
        CursorResult[Any],
        await db.execute(delete(ScenarioSnapshot).where(ScenarioSnapshot.expires_at <= cutoff)),
    )
    rcpt_result = cast(
        CursorResult[Any],
        await db.execute(
            delete(ScenarioMutationReceipt).where(ScenarioMutationReceipt.expires_at <= cutoff)
        ),
    )
    return {
        "snapshots_deleted": int(snap_result.rowcount or 0),
        "receipts_deleted": int(rcpt_result.rowcount or 0),
    }


async def _load_consent(db: AsyncSession, owner_id: uuid.UUID) -> Consent | None:
    row = await db.scalar(
        select(ConsentRecord).where(
            ConsentRecord.user_id == owner_id,
            ConsentRecord.scope == "save_scenario_history",
            ConsentRecord.revoked_at.is_(None),
        )
    )
    if row is None:
        return None
    return Consent(
        owner_id=owner_id,
        purpose_version=row.purpose_version,
        granted=row.purpose_version == SCENARIO_HISTORY_CONSENT_VERSION,
    )


async def _load_state(
    db: AsyncSession, owner_id: uuid.UUID, revision: int
) -> tuple[HistoryState, list[ScenarioSnapshot]]:
    rows = list(
        (
            await db.scalars(
                select(ScenarioSnapshot)
                .where(ScenarioSnapshot.owner_id == owner_id)
                .order_by(ScenarioSnapshot.created_at, ScenarioSnapshot.id)
            )
        ).all()
    )
    entries = tuple(
        Entry(id=row.id, value=SavedScenario.model_validate(row.payload_json))
        for row in rows
    )
    return HistoryState(owner_id=owner_id, revision=revision, entries=entries), rows


async def revoke_owner_snapshots_locked(
    db: AsyncSession, owner_id: uuid.UUID, now: datetime
) -> None:
    """Purge owner snapshots while preserving head revision. Caller owns lock order."""
    if not await tables_available(db):
        return
    head = await db.scalar(
        select(ScenarioHistoryHead)
        .where(ScenarioHistoryHead.owner_id == owner_id)
        .with_for_update()
    )
    if head is None:
        return
    result = cast(
        CursorResult[Any],
        await db.execute(delete(ScenarioSnapshot).where(ScenarioSnapshot.owner_id == owner_id)),
    )
    if result.rowcount:
        head.revision += 1
        head.updated_at = now


async def read_owner_history(
    db: AsyncSession, owner_id: uuid.UUID, now: datetime | None = None
) -> dict[str, Any]:
    cutoff = now or _utcnow()
    if not await tables_available(db):
        raise HistoryError("storage_unavailable")
    head = await lock_head(db, owner_id, cutoff)
    await purge_owner_expired(db, owner_id, cutoff)
    consent = await _load_consent(db, owner_id)
    state, rows = await _load_state(db, owner_id, head.revision)
    entries = read_history(state, owner_id, consent)
    meta = {row.id: row for row in rows}
    return {
        "revision": state.revision,
        "retention_days": RETENTION_DAYS,
        "entries": [
            {
                "id": str(entry.id),
                "value": entry.value.model_dump(mode="json", by_alias=True),
                "updated_at": meta[entry.id].updated_at.isoformat(),
                "expires_at": meta[entry.id].expires_at.isoformat(),
            }
            for entry in entries
        ],
    }


async def apply_owner_mutation(
    db: AsyncSession,
    owner_id: uuid.UUID,
    command: Upsert | Delete,
    now: datetime | None = None,
) -> dict[str, Any]:
    cutoff = now or _utcnow()
    if not await tables_available(db):
        raise HistoryError("storage_unavailable")
    head = await lock_head(db, owner_id, cutoff)
    await purge_owner_expired(db, owner_id, cutoff)
    consent = await _load_consent(db, owner_id)
    existing_receipt = await db.get(ScenarioMutationReceipt, (owner_id, command.request_key))
    receipt_model = (
        Receipt(
            owner_id=existing_receipt.owner_id,
            request_key=existing_receipt.request_key,
            request_digest=existing_receipt.request_digest,
            resulting_revision=existing_receipt.resulting_revision,
        )
        if existing_receipt is not None
        else None
    )
    state, rows = await _load_state(db, owner_id, head.revision)
    decision = decide_mutation(state, owner_id, consent, command, receipt_model)
    if decision.replayed or decision.state is None:
        return {
            "replayed": True,
            "revision": head.revision,
            "retention_days": RETENTION_DAYS,
            "receipt": {
                "request_key": str(decision.receipt.request_key),
                "resulting_revision": decision.receipt.resulting_revision,
            },
            "entries": None,
        }

    row_map = {row.id: row for row in rows}
    if isinstance(command, Upsert):
        payload = command.entry.value.model_dump(mode="json", by_alias=True)
        expires = cutoff + timedelta(days=RETENTION_DAYS)
        existing_row = row_map.get(command.entry.id)
        if existing_row is None:
            new_row = ScenarioSnapshot(
                owner_id=owner_id,
                id=command.entry.id,
                version=1,
                payload_json=payload,
                created_at=cutoff,
                updated_at=cutoff,
                expires_at=expires,
            )
            db.add(new_row)
            row_map[new_row.id] = new_row
        else:
            existing_row.payload_json = payload
            existing_row.updated_at = cutoff
            existing_row.expires_at = expires
    else:
        target = row_map.pop(command.entry_id, None)
        if target is not None:
            await db.delete(target)

    head.revision = decision.state.revision
    head.updated_at = cutoff
    db.add(
        ScenarioMutationReceipt(
            owner_id=owner_id,
            request_key=decision.receipt.request_key,
            request_digest=decision.receipt.request_digest,
            resulting_revision=decision.receipt.resulting_revision,
            created_at=cutoff,
            expires_at=cutoff + timedelta(days=RECEIPT_TTL_DAYS),
        )
    )
    await db.flush()
    return {
        "replayed": False,
        "revision": decision.state.revision,
        "retention_days": RETENTION_DAYS,
        "receipt": {
            "request_key": str(decision.receipt.request_key),
            "resulting_revision": decision.receipt.resulting_revision,
        },
        "entries": [
            {
                "id": str(entry.id),
                "value": entry.value.model_dump(mode="json", by_alias=True),
                "updated_at": row_map[entry.id].updated_at.isoformat(),
                "expires_at": row_map[entry.id].expires_at.isoformat(),
            }
            for entry in decision.state.entries
        ],
    }


async def delete_all_owner_history(
    db: AsyncSession, owner_id: uuid.UUID, now: datetime | None = None
) -> dict[str, Any]:
    """Delete all saved scenario snapshots; remains available after consent withdrawal."""
    cutoff = now or _utcnow()
    if not await tables_available(db):
        raise HistoryError("storage_unavailable")
    head = await lock_head(db, owner_id, cutoff)
    await purge_owner_expired(db, owner_id, cutoff)
    result = cast(
        CursorResult[Any],
        await db.execute(delete(ScenarioSnapshot).where(ScenarioSnapshot.owner_id == owner_id)),
    )
    deleted = int(result.rowcount or 0)
    if deleted > 0:
        head.revision += 1
        head.updated_at = cutoff
    return {
        "revision": head.revision,
        "deleted": deleted,
        "retention_days": RETENTION_DAYS,
    }
