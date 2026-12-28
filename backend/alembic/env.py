"""Alembic migration environment.

Configures the Alembic migration runner to work with async SQLAlchemy
and auto-discovers all ORM models from backend.app.models.db for
autogenerate support.
"""

import asyncio
import os
import ssl
from logging.config import fileConfig
from pathlib import Path
from typing import Any

import sqlalchemy as sa
from sqlalchemy import pool
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_engine_from_config

from alembic import context
from app.core.config import Settings, get_settings
from app.db.connection_url import async_database_url
from app.models.db import Base  # noqa: F401 — imported for side-effect (metadata registration)

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = Base.metadata

# Keep migrations pointed at the same configured database as the API instead
# of the localhost-only placeholder in alembic.ini (which fails in Compose).
_settings = get_settings()
config.set_main_option(
    "sqlalchemy.url",
    async_database_url(_settings.database_url).replace("%", "%%"),
)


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
    ca_path = Path(__file__).resolve().parents[1] / ".private" / "aiven-ca.pem"
    if not ca_path.is_file():
        return None
    ssl_context = ssl.create_default_context(cafile=str(ca_path))
    ssl_context.check_hostname = True
    ssl_context.verify_mode = ssl.CERT_REQUIRED
    return ssl_context


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode — emit SQL to stdout."""
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: sa.engine.Connection) -> None:
    context.configure(connection=connection, target_metadata=target_metadata)
    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    """Run migrations in 'online' mode with an async engine."""
    connect_args: dict[str, Any] = {}
    ssl_context = _dev_asyncpg_ssl_context(get_settings())
    if ssl_context is not None:
        connect_args["ssl"] = ssl_context
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
        connect_args=connect_args,
    )
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
