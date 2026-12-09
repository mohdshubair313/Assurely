"""Synchronous SQLAlchemy operations behind the stores' awaitable session API.

Python Workers cannot run SQLAlchemy's greenlet-based async ORM. Their socket
bridge can suspend synchronous operations, so serialize sessions explicitly for
the entire unit of work, including commit/rollback and close. No thread pool,
greenlet, polling task or process-local connection pool is used here.
"""
from __future__ import annotations

import asyncio
import ssl
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool


def workers_engine(database_url: str, *, ca_pem: str = "") -> Engine:
    """Direct Aiven access: verify both certificate chain and hostname.

    CA material is private deployment configuration, not a repository file.
    Never pass libpq/asyncpg URI SSL parameters through to pg8000 unmodified.
    """
    url = make_url(database_url)
    if url.get_backend_name() not in {"postgresql", "postgres"}:
        raise ValueError("Workers database access requires PostgreSQL.")
    query = dict(url.query)
    modes = [query.pop(key) for key in ("ssl", "sslmode") if key in query]
    if any(mode not in {"require", "verify-ca", "verify-full"} for mode in modes):
        raise ValueError("Workers database access requires verified TLS.")
    # No local CA paths are meaningful in an isolate; use private CA PEM instead.
    if any(key in query for key in ("sslrootcert", "sslcert", "sslkey")):
        raise ValueError("Configure DATABASE_CA_PEM rather than local certificate paths.")
    context = ssl.create_default_context(cadata=ca_pem or None)
    context.check_hostname = True
    context.verify_mode = ssl.CERT_REQUIRED
    return create_engine(
        url.set(drivername="postgresql+pg8000", query=query),
        poolclass=NullPool, hide_parameters=True, echo=False,
        connect_args={"ssl_context": context, "timeout": 5},
    )


class WorkersSession:
    """Only the operations used by application stores; unsupported APIs fail loudly."""

    def __init__(self, factory: Any, gate: asyncio.Lock) -> None:
        self._factory, self._gate = factory, gate
        self._session: Session | None = None

    async def __aenter__(self) -> WorkersSession:
        await self._gate.acquire()
        try:
            self._session = self._factory()
        except BaseException:
            self._gate.release()
            raise
        return self

    async def __aexit__(self, *exc: Any) -> None:
        try:
            self.session.close()  # rolls back any uncommitted transaction
        finally:
            self._session = None
            self._gate.release()

    @property
    def session(self) -> Session:
        if self._session is None:
            raise RuntimeError("Workers database sessions require an async context.")
        return self._session

    @asynccontextmanager
    async def begin(self) -> AsyncGenerator[None, None]:
        with self.session.begin():
            yield

    def add(self, *args: Any, **kwargs: Any) -> None:
        self.session.add(*args, **kwargs)

    def add_all(self, *args: Any, **kwargs: Any) -> None:
        self.session.add_all(*args, **kwargs)

    def in_transaction(self) -> bool:
        return self.session.in_transaction()

    async def execute(self, *args: Any, **kwargs: Any) -> Any:
        return self.session.execute(*args, **kwargs)

    async def scalar(self, *args: Any, **kwargs: Any) -> Any:
        return self.session.scalar(*args, **kwargs)

    async def scalars(self, *args: Any, **kwargs: Any) -> Any:
        return self.session.scalars(*args, **kwargs)

    async def get(self, *args: Any, **kwargs: Any) -> Any:
        return self.session.get(*args, **kwargs)

    async def flush(self) -> None:
        self.session.flush()

    async def commit(self) -> None:
        self.session.commit()

    async def rollback(self) -> None:
        self.session.rollback()


class WorkersSessionFactory:
    def __init__(self, engine: Engine) -> None:
        self.engine = engine
        self._factory = sessionmaker(engine, expire_on_commit=False, autoflush=False)
        self._gate = asyncio.Lock()

    def __call__(self) -> WorkersSession:
        return WorkersSession(self._factory, self._gate)


class WorkersEngineLifecycle:
    """Preserve the existing asynchronous shutdown contract without greenlet."""

    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    async def dispose(self) -> None:
        self.engine.dispose()
