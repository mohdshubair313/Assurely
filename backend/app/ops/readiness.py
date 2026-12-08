"""Bounded dependency probes. Never return connection details or approval data."""

from __future__ import annotations

import asyncio
import logging

from sqlalchemy import text

from app.cache.redis_client import get_redis_client
from app.db.schema import compatible_schema
from app.db.session import AsyncSessionLocal

logger = logging.getLogger(__name__)


async def dependencies_ready() -> bool:
    async def database_ready() -> bool:
        async with AsyncSessionLocal() as db:
            version = await db.scalar(text("SELECT version_num FROM alembic_version"))
            from app.core.config import get_settings

            return compatible_schema(version, get_settings())

    async def redis_ready() -> bool:
        from app.core.workers_context import workers_bindings

        env = workers_bindings()
        if env is not None:
            from app.core.workers_quota import quota_request

            return (await quota_request(env, "readiness", "health"))["ready"] is True
        redis = await get_redis_client()
        return redis is not None and bool(await redis.ping())

    try:
        async with asyncio.timeout(5):
            results = await asyncio.gather(database_ready(), redis_ready(), return_exceptions=True)
            for name, result in zip(("database", "redis"), results, strict=True):
                if result is not True:
                    logger.warning(
                        "Readiness dependency %s unavailable (%s)",
                        name,
                        type(result).__name__ if isinstance(result, BaseException) else "false",
                    )
            return all(result is True for result in results)
    except Exception as exc:
        logger.warning("Readiness probe failed (%s)", type(exc).__name__)
        return False
