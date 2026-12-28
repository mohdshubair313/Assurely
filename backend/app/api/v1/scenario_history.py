"""Owner-scoped API for optional fictional claim-cost explorer scenario sync."""
from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import TypeAdapter, ValidationError

from app.core.security import require_authenticated_user_id
from app.db.scenario_history_store import (
    apply_owner_mutation,
    delete_all_owner_history,
    read_owner_history,
)
from app.db.session import AsyncSessionLocal
from app.ops.scenario_history import Delete, HistoryError, Upsert

router = APIRouter()
MAX_BODY_BYTES = 16_384
_MUTATION_ADAPTER: TypeAdapter[Upsert | Delete] = TypeAdapter(Upsert | Delete)

_ERROR_MAP: dict[str, tuple[int, str]] = {
    "consent_required": (403, "Scenario history storage consent is required."),
    "not_found": (404, "Saved scenario not found."),
    "revision_conflict": (
        409,
        "Scenario history changed on another device. Refresh before saving.",
    ),
    "request_conflict": (
        409,
        "This scenario request key was used for a different change.",
    ),
    "history_full": (
        409,
        "Scenario history is full. Remove a scenario before adding another.",
    ),
    "storage_unavailable": (
        503,
        "Scenario history storage is unavailable.",
    ),
}


def _raise_for_history_error(exc: HistoryError) -> None:
    status_code, detail = _ERROR_MAP.get(
        exc.code, (409, "Scenario history request could not be completed.")
    )
    raise HTTPException(status_code=status_code, detail=detail) from exc


@router.get("/scenario-history")
async def get_scenario_history(
    owner_id: Annotated[uuid.UUID, Depends(require_authenticated_user_id)],
) -> dict[str, Any]:
    try:
        async with AsyncSessionLocal() as db, db.begin():
            return await read_owner_history(db, owner_id)
    except HistoryError as exc:
        _raise_for_history_error(exc)
        raise AssertionError("unreachable") from exc


@router.post("/scenario-history/mutations")
async def mutate_scenario_history(
    request: Request,
    owner_id: Annotated[uuid.UUID, Depends(require_authenticated_user_id)],
) -> dict[str, Any]:
    raw = await request.body()
    if len(raw) > MAX_BODY_BYTES:
        raise HTTPException(status_code=413, detail="Scenario mutation request is too large.")
    try:
        command = _MUTATION_ADAPTER.validate_json(raw)
    except ValidationError as exc:
        raise HTTPException(
            status_code=422, detail="Check the fictional scenario details."
        ) from exc
    try:
        async with AsyncSessionLocal() as db, db.begin():
            return await apply_owner_mutation(db, owner_id, command)
    except HistoryError as exc:
        _raise_for_history_error(exc)
        raise AssertionError("unreachable") from exc


@router.delete("/scenario-history")
async def clear_scenario_history(
    owner_id: Annotated[uuid.UUID, Depends(require_authenticated_user_id)],
) -> dict[str, Any]:
    try:
        async with AsyncSessionLocal() as db, db.begin():
            return await delete_all_owner_history(db, owner_id)
    except HistoryError as exc:
        _raise_for_history_error(exc)
        raise AssertionError("unreachable") from exc
