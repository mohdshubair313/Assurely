import asyncio
import ssl

import pytest
from sqlalchemy import create_engine, text

from app.db.workers_session import WorkersSessionFactory, workers_engine


@pytest.mark.asyncio
async def test_units_of_work_are_serialized_and_rollback_on_error():
    engine = create_engine("sqlite://")
    with engine.begin() as db:
        db.execute(text("CREATE TABLE acceptance (id INTEGER PRIMARY KEY)"))
    factory = WorkersSessionFactory(engine)
    entered = asyncio.Event()
    release = asyncio.Event()
    order = []

    async def first():
        with pytest.raises(ValueError):
            async with factory() as db, db.begin():
                await db.execute(text("INSERT INTO acceptance VALUES (1)"))
                entered.set()
                await release.wait()
                order.append("rollback")
                raise ValueError("synthetic failure")

    async def second():
        await entered.wait()
        async with factory() as db, db.begin():
            order.append("second")
            assert await db.scalar(text("SELECT COUNT(*) FROM acceptance")) == 0
            await db.execute(text("INSERT INTO acceptance VALUES (2)"))

    one = asyncio.create_task(first())
    two = asyncio.create_task(second())
    await entered.wait()
    await asyncio.sleep(0)
    assert order == []
    release.set()
    await asyncio.gather(one, two)
    assert order == ["rollback", "second"]
    async with factory() as db:
        assert list((await db.scalars(text("SELECT id FROM acceptance"))).all()) == [2]
    engine.dispose()


@pytest.mark.parametrize("mode", ["disable", "allow", "prefer"])
def test_workers_rejects_unverified_tls(mode):
    with pytest.raises(ValueError, match="verified TLS"):
        workers_engine(f"postgresql://synthetic:synthetic@db.invalid/demo?sslmode={mode}")


@pytest.mark.parametrize("scheme", ["postgresql", "postgres", "postgresql+asyncpg"])
def test_plain_aiven_uri_is_normalized_without_tls_downgrade(monkeypatch, scheme):
    captured = {}

    def engine(url, **kwargs):
        captured.update(url=url, **kwargs)
        return object()

    monkeypatch.setattr("app.db.workers_session.create_engine", engine)
    workers_engine(f"{scheme}://synthetic:synthetic@db.invalid/demo?sslmode=require")
    assert captured["url"].drivername == "postgresql+pg8000"
    assert "sslmode" not in captured["url"].query
    context = captured["connect_args"]["ssl_context"]
    assert context.check_hostname and context.verify_mode == ssl.CERT_REQUIRED
    assert captured["hide_parameters"] is True


def test_local_certificate_paths_are_not_silently_ignored():
    with pytest.raises(ValueError, match="DATABASE_CA_PEM"):
        workers_engine("postgresql://db.invalid/demo?sslrootcert=private.pem")
