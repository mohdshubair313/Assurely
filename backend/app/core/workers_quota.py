"""Quota binding client. Binding errors fail closed, never fall back to memory."""
from __future__ import annotations

import asyncio
import hashlib
import json
from typing import Any, cast

from app.core.config import get_settings


async def quota_request(
    env: Any, session_id: str, action: str, tokens: int = 0
) -> dict[str, Any]:
    settings = get_settings()
    key = hashlib.sha256(f"{settings.auth_issuer}\0{session_id}".encode()).hexdigest()
    stub = env.QUOTAS.get(env.QUOTAS.idFromName(key))
    payload = {"max_calls": settings.rate_limit_calls_per_minute,
               "max_tokens": settings.rate_limit_tokens_per_session}
    if action == "tokens":
        payload["tokens"] = tokens
    async with asyncio.timeout(5):
        response = await stub.fetch("https://private-quota/" + action, method="POST",
                                    body=json.dumps(payload),
                                    headers={"Content-Type": "application/json"})
        if not response.ok:
            raise RuntimeError("Shared usage storage is unavailable.")
        raw_result: Any = await response.json()
    if not isinstance(raw_result, dict):
        message = (
            "Shared usage storage is unavailable."
            if action == "health"
            else "Shared usage receipt is invalid."
        )
        raise RuntimeError(message)
    result = cast(dict[str, Any], raw_result)
    if action == "health":
        if result.get("ready") is not True:
            raise RuntimeError("Shared usage storage is unavailable.")
        return result
    fields = {"calls_used_minute", "calls_remaining_minute", "tokens_used_session",
              "tokens_remaining_session", "retry_after_seconds"}
    if (type(result.get("allowed")) is not bool
            or not all(type(result.get(key)) is int and result[key] >= 0 for key in fields)):
        raise RuntimeError("Shared usage receipt is invalid.")
    return result
