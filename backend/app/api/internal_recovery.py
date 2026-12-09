"""Private operator endpoints; dedicated token required even in development."""

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Request

from app.core.config import get_settings
from app.core.service_boundary import authenticate
from app.db.session import AsyncSessionLocal
from app.voice.scheduled import discover, recover_session


def authorize(request: Request) -> None:
    authenticate(request, get_settings().recovery_service_token.get_secret_value())


router = APIRouter(prefix="/internal/voice/recovery", dependencies=[Depends(authorize)])


@router.post("/discover")
async def discovery(after: uuid.UUID | None = None) -> dict[str, Any]:
    return await discover(AsyncSessionLocal, get_settings(), after)


@router.post("/{session_id}")
async def recovery(session_id: uuid.UUID) -> dict[str, Any]:
    return await recover_session(AsyncSessionLocal, get_settings(), session_id)
