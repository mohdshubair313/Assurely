"""Short synchronous transactions run in FastAPI's dependency thread pool.

No provider API call, email matching or user-supplied local UUID is involved.
"""

import importlib.util
import os
import ssl
import uuid
from functools import lru_cache
from pathlib import Path
from typing import Any, cast

from fastapi import HTTPException
from sqlalchemy import create_engine, event, insert, select, text
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import Settings, get_settings
from app.db.connection_urls import checkpoint_conninfo
from app.models.db.auth_identity import AuthEvent, AuthIdentity
from app.models.db.user import User


def _dev_ca_path(settings: Settings, database_url: str) -> Path | None:
    if settings.environment != "development":
        return None
    if os.environ.get("PGSSLROOTCERT") or settings.database_ca_pem.get_secret_value():
        return None
    query = make_url(database_url).query
    if query.get("ssl") != "verify-full" and query.get("sslmode") != "verify-full":
        return None
    if "sslrootcert" in query:
        return None
    ca_path = Path(__file__).resolve().parents[2] / ".private" / "aiven-ca.pem"
    return ca_path if ca_path.is_file() else None


@lru_cache(maxsize=2)
def _engine(url: str) -> Engine:
    settings = get_settings()
    if settings.database_access_mode == "workers_sync":
        from app.db.workers_session import workers_engine

        return workers_engine(url, ca_pem=settings.database_ca_pem.get_secret_value())
    ca_path = _dev_ca_path(settings, url)
    if (
        settings.environment == "development"
        and os.name != "posix"
        and ca_path is not None
        and importlib.util.find_spec("pg8000") is not None
    ):
        parsed = make_url(url)
        query = dict(parsed.query)
        for key in ("ssl", "sslmode", "sslrootcert", "sslcert", "sslkey"):
            query.pop(key, None)
        ssl_context = ssl.create_default_context(cafile=str(ca_path))
        ssl_context.check_hostname = True
        ssl_context.verify_mode = ssl.CERT_REQUIRED
        engine = create_engine(
            parsed.set(drivername="postgresql+pg8000", query=query),
            pool_pre_ping=True,
            pool_size=settings.identity_pool_size,
            max_overflow=settings.identity_pool_overflow,
            pool_timeout=5,
            hide_parameters=True,
            connect_args={"ssl_context": ssl_context, "timeout": 5},
        )

        @event.listens_for(engine, "connect")
        def _set_timeouts(dbapi_connection: Any, _connection_record: Any) -> None:
            cursor = dbapi_connection.cursor()
            try:
                cursor.execute("SET statement_timeout = 5000")
                cursor.execute("SET lock_timeout = 5000")
            finally:
                cursor.close()
            if hasattr(dbapi_connection, "commit"):
                dbapi_connection.commit()

        return engine
    parsed = make_url(checkpoint_conninfo(url)).set(drivername="postgresql+psycopg")
    connect_args: dict[str, Any] = {
        "connect_timeout": 5,
        "options": "-c statement_timeout=5000 -c lock_timeout=5000",
    }
    if ca_path is not None:
        connect_args["sslrootcert"] = str(ca_path)
    return create_engine(parsed, pool_pre_ping=True,
                         pool_size=settings.identity_pool_size,
                         max_overflow=settings.identity_pool_overflow,
                         pool_timeout=5, hide_parameters=True,
                         connect_args=connect_args)


def resolve_identity(issuer: str, subject: str) -> uuid.UUID:
    try:
        with _engine(get_settings().database_url).begin() as db:
            # Serialize first-use creation, including concurrent first requests.
            db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
                       {"key": f"clerk:{issuer}:{subject}"})
            row = db.execute(select(AuthIdentity.user_id, AuthIdentity.disabled).where(
                AuthIdentity.provider == "clerk", AuthIdentity.issuer == issuer,
                AuthIdentity.subject == subject,
            )).first()
            if row is not None:
                if row.disabled:
                    raise HTTPException(403, "This account is disabled.")
                return cast(uuid.UUID, row.user_id)
            local_id = uuid.uuid4()
            db.execute(insert(User).values(id=local_id, role="customer"))
            db.execute(insert(AuthIdentity).values(id=uuid.uuid4(), provider="clerk",
                       issuer=issuer, subject=subject, user_id=local_id))
            db.execute(insert(AuthEvent).values(id=uuid.uuid4(), user_id=local_id,
                       action="identity_created", details={"provider": "clerk", "issuer": issuer}))
            return local_id
    except SQLAlchemyError as exc:
        raise HTTPException(503, "Identity storage is unavailable.") from exc
