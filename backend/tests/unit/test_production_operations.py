"""Deployment probes and startup must fail closed without leaking dependency errors."""

import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.db.connection_urls import checkpoint_conninfo
from app.main import create_app
from app.ops.readiness import dependencies_ready
from app.ops.serve import checked_configuration


@pytest.mark.parametrize("mode", ["verify-full", "require", "disable"])
def test_checkpoint_tls_option_is_translated_without_downgrade(mode):
    from sqlalchemy.engine import make_url

    url = make_url(checkpoint_conninfo(
        f"postgresql+asyncpg://service:encoded%40password@db.example/service?ssl={mode}"))
    assert url.password == "encoded@password"
    assert url.drivername == "postgresql"
    assert url.query["sslmode"] == mode and "ssl" not in url.query
    if mode == "verify-full":
        assert url.query["sslrootcert"] == "system"


def test_conflicting_tls_modes_fail():
    with pytest.raises(ValueError, match="Conflicting"):
        checkpoint_conninfo("postgresql+asyncpg://host/db?ssl=verify-full&sslmode=disable")


@pytest.mark.asyncio
@pytest.mark.parametrize("db_ok,redis_ok,failed_dependencies", [
    (True, True, set()),
    (False, True, {"database"}),
    (True, False, {"redis"}),
    (False, False, {"database", "redis"}),
])
async def test_readiness_checks_both_dependencies(db_ok, redis_ok, failed_dependencies, caplog):
    db = AsyncMock()
    db.__aenter__.return_value = db
    db.scalar.side_effect = (
        ["020_life_policy", True] if db_ok else ["012_voice_lifecycle"]
    )
    redis = AsyncMock()
    redis.ping.return_value = redis_ok
    with patch("app.ops.readiness.AsyncSessionLocal", return_value=db), patch(
        "app.ops.readiness.get_redis_client", AsyncMock(return_value=redis),
    ):
        assert await dependencies_ready() is (db_ok and redis_ok)
    assert {
        record.name.removeprefix("app.ops.readiness.")
        for record in caplog.records
        if record.name.startswith("app.ops.readiness.")
    } == failed_dependencies


@pytest.mark.asyncio
async def test_dependency_exception_is_sanitized():
    with patch("app.ops.readiness.AsyncSessionLocal", side_effect=RuntimeError("secret-dsn")):
        assert not await dependencies_ready()


@pytest.mark.asyncio
@pytest.mark.parametrize("recover", [True, False])
async def test_readiness_retries_one_transient_redis_ping_only(recover):
    from redis.exceptions import ConnectionError as RedisConnectionError

    db = AsyncMock()
    db.__aenter__.return_value = db
    db.scalar.side_effect = ["020_life_policy", True]
    redis = AsyncMock()
    redis.ping.side_effect = [RedisConnectionError(), True if recover else RedisConnectionError()]
    with patch("app.ops.readiness.AsyncSessionLocal", return_value=db), patch(
        "app.ops.readiness.get_redis_client", AsyncMock(return_value=redis),
    ):
        assert await dependencies_ready() is recover
    assert redis.ping.await_count == 2


@pytest.mark.parametrize("diagnostics,runtime,dependencies,code", [
    (True, True, True, 200), (False, True, True, 503),
    (True, False, True, 503), (True, True, False, 503),
])
def test_production_readiness_requires_diagnostics_runtime_and_dependencies(
    diagnostics, runtime, dependencies, code,
):
    with patch("app.main.get_settings", return_value=SimpleNamespace(
        environment="production", cors_origins=[])), patch(
        "app.api.v1.message._production_graph", object() if runtime else None,
    ), patch("app.ops.readiness.dependencies_ready", AsyncMock(return_value=dependencies)):
        app = create_app()
        app.state.exception_sink = SimpleNamespace(failed=not diagnostics)
        app.state.voice_recovery_ready = True
        app.state.voice_recovery_task = SimpleNamespace(done=lambda: False)
        response = TestClient(app).get("/ready")
        assert response.status_code == code
        assert response.json() == {"status": "ready" if code == 200 else "unavailable"}
        assert response.headers["cache-control"] == "no-store"


@pytest.mark.asyncio
@pytest.mark.parametrize("passed", [True, False])
async def test_production_entrypoint_closes_preflight_pool(passed, capsys):
    with patch("app.ops.serve.report", AsyncMock(return_value={
        "configuration_passed": passed, "production_release_authorized": False,
    })), patch("app.ops.serve.async_engine", SimpleNamespace(dispose=AsyncMock())) as engine:
        assert await checked_configuration() is passed
        engine.dispose.assert_awaited_once()
        assert not json.loads(capsys.readouterr().out)["production_release_authorized"]


@pytest.mark.asyncio
async def test_production_entrypoint_sanitizes_failures(capsys):
    with patch("app.ops.serve.report", AsyncMock(side_effect=RuntimeError("secret"))), patch(
        "app.ops.serve.async_engine", SimpleNamespace(dispose=AsyncMock()),
    ):
        assert not await checked_configuration()
    assert "secret" not in capsys.readouterr().out


@pytest.mark.parametrize("key,code", [(None, 403), ("wrong", 403), ("s" * 40, 404)])
def test_gateway_secret_required_before_any_non_development_route(key, code):
    from pydantic import SecretStr

    settings = SimpleNamespace(environment="production", cors_origins=[],
                               backend_gateway_token=SecretStr("s" * 40))
    with patch("app.main.get_settings", return_value=settings):
        headers = {"X-Assurely-Gateway-Key": key} if key else {}
        response = TestClient(create_app()).get("/not-a-route", headers=headers)
        assert response.status_code == code
        assert "s" * 40 not in response.text


def test_gateway_missing_configuration_and_duplicate_keys_fail_closed():
    from pydantic import SecretStr

    settings = SimpleNamespace(environment="production", cors_origins=[],
                               backend_gateway_token=SecretStr(""))
    with patch("app.main.get_settings", return_value=settings):
        client = TestClient(create_app())
        assert client.get("/not-a-route").status_code == 403
        settings.backend_gateway_token = SecretStr("s" * 40)
        assert client.get("/not-a-route", headers=[
            ("X-Assurely-Gateway-Key", "s" * 40),
            ("X-Assurely-Gateway-Key", "s" * 40),
        ]).status_code == 403


@pytest.mark.asyncio
async def test_redis_initialization_failure_does_not_log_url_or_provider_error(caplog):
    from app.cache.redis_client import get_redis_client

    secret = "synthetic-password-do-not-log"
    with patch("app.cache.redis_client._redis_client", None), patch(
        "app.cache.redis_client.get_settings", return_value=SimpleNamespace(
            redis_url=f"rediss://service:{secret}@redis.invalid:6379/0"),
    ), patch("redis.asyncio.from_url", side_effect=ValueError(secret)):
        assert await get_redis_client() is None
    assert "Redis client initialization failed" in caplog.text
    assert secret not in caplog.text and "redis.invalid" not in caplog.text


def test_deployment_requires_verified_transport_and_gateway_configuration():
    from app.core.config import Settings
    from app.ops.preflight import configuration_checks

    settings = Settings(_env_file=None, database_url=(
        "postgresql+asyncpg://service:synthetic-password@db.invalid/assurely?ssl=verify-full"),
        redis_url="rediss://service:synthetic-password@redis.invalid:6379/0",
        backend_gateway_token="s" * 40)
    checks = configuration_checks(settings)
    assert checks["database_verified_tls"] and checks["redis_authenticated_tls"]
    assert checks["trusted_gateway_configured"]
    settings.database_url = "postgresql+asyncpg://service:synthetic-password@db.invalid/assurely"
    settings.redis_url = "redis://redis.invalid:6379/0"
    checks = configuration_checks(settings)
    assert not checks["database_verified_tls"] and not checks["redis_authenticated_tls"]


@pytest.mark.parametrize('ready,done', [(False,False),(True,True)])
def test_unhealthy_or_stopped_voice_recovery_blocks_readiness(ready,done):
    with patch('app.main.get_settings',return_value=SimpleNamespace(
        environment='production',cors_origins=[])),patch(
            'app.api.v1.message._production_graph',object()),patch(
            'app.ops.readiness.dependencies_ready',AsyncMock(return_value=True)):
        application=create_app()
        application.state.exception_sink=SimpleNamespace(failed=False)
        application.state.voice_recovery_ready=ready
        application.state.voice_recovery_task=SimpleNamespace(done=lambda:done)
        assert TestClient(application).get('/ready').status_code==503


@pytest.mark.asyncio
@pytest.mark.parametrize("revision,table_exists", [
    ("017_voice_byol_turns", True), ("020_life_policy", False),
])
async def test_readiness_requires_private_policy_revision_and_storage(revision, table_exists):
    db = AsyncMock()
    db.__aenter__.return_value = db
    db.scalar.side_effect = [revision, table_exists]
    redis = AsyncMock()
    redis.ping.return_value = True
    with patch("app.ops.readiness.AsyncSessionLocal", return_value=db), patch(
        "app.ops.readiness.get_redis_client", AsyncMock(return_value=redis),
    ):
        assert not await dependencies_ready()
    assert db.scalar.await_count == (2 if revision == "020_life_policy" else 1)


def test_auth_identity_engine_uses_pg8000_only_in_windows_dev_and_preserves_psycopg_in_prod(
    tmp_path, monkeypatch,
):
    import os
    import ssl
    from pathlib import Path

    from app.core.config import Settings
    from app.db import auth_identity

    ca_file = tmp_path / "ca.pem"
    ca_file.write_text("dummy-ca", encoding="utf-8")
    dsn = "postgres://svc:pw@db.invalid:18314/defaultdb?ssl=verify-full"

    monkeypatch.setattr(auth_identity.ssl, "create_default_context", lambda cafile: (
        SimpleNamespace(cafile=cafile, check_hostname=False, verify_mode=ssl.CERT_NONE)
    ))
    captured: list[tuple[object, dict[str, object]]] = []

    def fake_create_engine(url, **kwargs):
        captured.append((url, kwargs))
        return SimpleNamespace(url=url, kwargs=kwargs, dispose=lambda: None)

    monkeypatch.setattr(auth_identity, "create_engine", fake_create_engine)
    monkeypatch.setattr(auth_identity.event, "listens_for", lambda *a, **kw: (lambda fn: fn))
    monkeypatch.setattr(auth_identity, "_dev_ca_path", lambda settings, _url: (
        ca_file if settings.environment == "development" else None
    ))

    # 1. Windows development with pg8000 available -> pg8000 + verified SSLContext
    auth_identity._engine.cache_clear()
    monkeypatch.setattr(auth_identity.os, "name", "nt")
    monkeypatch.setattr(auth_identity.importlib.util, "find_spec", lambda name: object())
    monkeypatch.setattr(auth_identity, "get_settings", lambda: Settings(
        _env_file=None, environment="development", database_url=dsn,
    ))
    dev_engine = auth_identity._engine(dsn)
    assert dev_engine.url.drivername == "postgresql+pg8000"
    assert dev_engine.url.query == {}
    ssl_ctx = dev_engine.kwargs["connect_args"]["ssl_context"]
    assert ssl_ctx.cafile == str(ca_file)
    assert ssl_ctx.check_hostname is True
    assert ssl_ctx.verify_mode == ssl.CERT_REQUIRED

    # 2. staging/production -> always psycopg + checkpoint_conninfo(url)
    for env_name in ("staging", "production"):
        auth_identity._engine.cache_clear()
        monkeypatch.setattr(auth_identity, "get_settings", lambda e=env_name: Settings(
            _env_file=None, environment=e, database_url=dsn,
        ))
        prod_engine = auth_identity._engine(dsn)
        assert prod_engine.url.drivername == "postgresql+psycopg"
        assert prod_engine.url.query["sslmode"] == "verify-full"
        assert prod_engine.url.query["sslrootcert"] == "system"

    # 3. POSIX development -> preserves psycopg + checkpoint_conninfo(url)
    auth_identity._engine.cache_clear()
    monkeypatch.setattr(auth_identity.os, "name", "posix")
    monkeypatch.setattr(auth_identity, "get_settings", lambda: Settings(
        _env_file=None, environment="development", database_url=dsn,
    ))
    posix_engine = auth_identity._engine(dsn)
    assert posix_engine.url.drivername == "postgresql+psycopg"
    assert posix_engine.url.query["sslmode"] == "verify-full"
    auth_identity._engine.cache_clear()
    assert Path(ca_file).exists() and os.name in {"nt", "posix"}
