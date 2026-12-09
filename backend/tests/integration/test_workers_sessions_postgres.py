"""Real PostgreSQL acceptance in an explicitly disposable local test database."""
import os
import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import DateTime, create_engine, select, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.pool import NullPool

from app.db.workers_session import WorkersSessionFactory


class AcceptanceBase(DeclarativeBase):
    pass


class AcceptanceRecord(AcceptanceBase):
    __tablename__ = "workers_adapter_acceptance"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    body: Mapped[dict] = mapped_column(JSONB)
    created: Mapped[datetime] = mapped_column(DateTime(timezone=True))


@pytest.fixture
def engine():
    uri = os.getenv("WORKERS_TEST_DATABASE_URL")
    if not uri:
        pytest.skip("Requires disposable local Workers acceptance PostgreSQL")
    parsed = make_url(uri)
    if (parsed.host != "127.0.0.1" or parsed.port != 55439
            or parsed.database != "workers_acceptance"):
        raise RuntimeError("This test must never create tables in an application database")
    # Plaintext is restricted to this localhost-only disposable fixture, never Aiven.
    value = create_engine(parsed, poolclass=NullPool, connect_args={"ssl_context": False})
    AcceptanceBase.metadata.create_all(value)
    try:
        yield value
    finally:
        AcceptanceBase.metadata.drop_all(value)
        value.dispose()


@pytest.mark.asyncio
async def test_worker_adapter_preserves_orm_uuid_jsonb_dates_and_transactions(engine):
    factory = WorkersSessionFactory(engine)
    identifier, created = uuid.uuid4(), datetime.now(UTC)
    async with factory() as db, db.begin():
        db.add(AcceptanceRecord(id=identifier, body={"approved": False, "sources": ["synthetic"]},
                                created=created))
        await db.flush()
        assert db.in_transaction()
    async with factory() as db:
        row = await db.get(AcceptanceRecord, identifier, with_for_update=True)
        assert row.id == identifier and row.created == created
        assert row.body == {"approved": False, "sources": ["synthetic"]}
        row.body = {"approved": True}
        await db.rollback()
    async with factory() as db:
        row = await db.scalar(select(AcceptanceRecord).where(AcceptanceRecord.id == identifier))
        assert row.body["approved"] is False


@pytest.mark.asyncio
async def test_transaction_advisory_locks_exclude_other_connections_and_release_on_rollback(engine):
    first, second = WorkersSessionFactory(engine), WorkersSessionFactory(engine)
    lock = text("SELECT pg_try_advisory_xact_lock(hashtextextended(:key, 0))")
    key = {"key": "workers:disposable:synthetic-lock"}
    async with first() as one, one.begin(), second() as two, two.begin():
        assert await one.scalar(lock, key) is True
        assert await two.scalar(lock, key) is False
        await one.rollback()
        assert await two.scalar(lock, key) is True
