"""SQLAlchemy async engine and session factory.

Creates the async engine from DATABASE_URL and provides:
  - ``async_engine``:   the SQLAlchemy async engine instance
  - ``AsyncSessionLocal``: an async sessionmaker for dependency injection
  - ``get_db()``:       a FastAPI dependency that yields a scoped session

Uses ``asyncpg`` as the async Postgres driver.
"""

from __future__ import annotations

import os
import ssl
from collections.abc import AsyncGenerator
from pathlib import Path
from typing import Any, cast

from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import Settings, get_settings
from app.db.connection_url import async_database_url


def _dev_asyncpg_ssl_context(settings: Settings) -> ssl.SSLContext | None:
    if settings.environment != "development" or settings.database_access_mode != "asyncpg":
        return None
    if os.environ.get("PGSSLROOTCERT") or settings.database_ca_pem.get_secret_value():
        return None
    query = make_url(settings.database_url).query
    if query.get("ssl") != "verify-full" and query.get("sslmode") != "verify-full":
        return None
    if "sslrootcert" in query:
        return None
    ca_path = Path(__file__).resolve().parents[2] / ".private" / "aiven-ca.pem"
    if not ca_path.is_file():
        return None
    ssl_context = ssl.create_default_context(cafile=str(ca_path))
    ssl_context.check_hostname = True
    ssl_context.verify_mode = ssl.CERT_REQUIRED
    return ssl_context


settings = get_settings()

async_engine: Any
AsyncSessionLocal: Any
if settings.database_access_mode == "workers_sync":
    from app.db.workers_session import (
        WorkersEngineLifecycle,
        WorkersSessionFactory,
        workers_engine,
    )

    _workers_engine = workers_engine(
        settings.database_url, ca_pem=settings.database_ca_pem.get_secret_value(),
    )
    async_engine = WorkersEngineLifecycle(_workers_engine)
    AsyncSessionLocal = WorkersSessionFactory(_workers_engine)
else:
    connect_args: dict[str, Any] = {}
    _dev_ssl_context = _dev_asyncpg_ssl_context(settings)
    if _dev_ssl_context is not None:
        connect_args["ssl"] = _dev_ssl_context
    async_engine = create_async_engine(
        async_database_url(settings.database_url),
        # SQL values may contain profile data; LOG_LEVEL must never enable their export.
        echo=False,
        hide_parameters=True,
        pool_pre_ping=True,
        pool_size=settings.database_pool_size,
        max_overflow=settings.database_pool_overflow,
        connect_args=connect_args,
    )
    AsyncSessionLocal = async_sessionmaker(
        bind=async_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autocommit=False,
        autoflush=False,
    )


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency for obtaining an async database session."""
    async with AsyncSessionLocal() as session:
        try:
            yield cast(AsyncSession, session)
            await session.commit()
        except Exception:
            await session.rollback()
            raise
