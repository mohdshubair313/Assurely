"""Bounded dependency probes. Never return connection details or approval data."""

from __future__ import annotations

import asyncio
import logging

from sqlalchemy import text

from app.cache.redis_client import get_redis_client
from app.db.schema import compatible_schema
from app.db.session import AsyncSessionLocal

logger = logging.getLogger(__name__)

PRIVATE_POLICY_TABLES = (
    "customer_policies", "customer_policy_documents", "customer_policy_members",
    "customer_policy_turns", "customer_policy_reviews", "customer_policy_review_events",
    "customer_policy_question_requests", "policy_learning_events",
)


async def dependencies_ready() -> bool:
    async def database_ready() -> bool:
        async with AsyncSessionLocal() as db:
            version = await db.scalar(text("SELECT version_num FROM alembic_version"))
            from app.core.config import get_settings

            if not compatible_schema(version, get_settings(), require_private_policies=True):
                return False
            # These APIs are always mounted. A revision marker alone cannot prove
            # that the document/review storage actually exists.
            return await db.scalar(text(
                "SELECT bool_and(to_regclass(name) IS NOT NULL) "
                "FROM unnest(CAST(:table_names AS text[])) AS required_tables(name)"
            ), {"table_names": list(PRIVATE_POLICY_TABLES)}) is True

    async def redis_ready() -> bool:
        from app.core.workers_context import workers_bindings

        env = workers_bindings()
        if env is not None:
            from app.core.workers_quota import quota_request

            return (await quota_request(env, "readiness", "health"))["ready"] is True
        redis = await get_redis_client()
        if redis is None:
            return False
        from redis.exceptions import ConnectionError as RedisConnectionError
        from redis.exceptions import TimeoutError as RedisTimeoutError

        try:
            return bool(await redis.ping())
        except (RedisConnectionError, RedisTimeoutError):
            # A stale pooled connection can fail once after inactivity. PING is
            # idempotent and the enclosing five-second deadline still applies.
            # Other Redis operations (including rate-limit writes) are unchanged.
            return bool(await redis.ping())

    try:
        async with asyncio.timeout(5):
            results = await asyncio.gather(database_ready(), redis_ready(), return_exceptions=True)
            for name, result in zip(("database", "redis"), results, strict=True):
                if result is not True:
                    # The privacy filter preserves logger names and removes message arguments.
                    logger.getChild(name).warning("Readiness dependency unavailable")
            return all(result is True for result in results)
    except Exception as exc:
        logger.warning("Readiness probe failed (%s)", type(exc).__name__)
        return False
