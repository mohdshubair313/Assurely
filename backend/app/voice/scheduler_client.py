"""Notifications are hints. Cron reconciles ledger commits missed by notifications."""

import httpx

from app.core.config import Settings
from app.core.service_boundary import private_origin


async def scheduler_request(settings: Settings, path: str) -> bool:
    try:
        token = settings.recovery_scheduler_token.get_secret_value()
        if len(token) < 32:
            return False
        origin = private_origin(settings.recovery_scheduler_url)
        async with httpx.AsyncClient(timeout=3, follow_redirects=False, trust_env=False) as client:
            response = await client.post(origin + path,
                                         headers={"Authorization": "Bearer " + token})
            return response.status_code == 200
    except (httpx.HTTPError, ValueError):
        return False
