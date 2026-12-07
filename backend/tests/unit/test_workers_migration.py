"""Synthetic migration boundary tests; no database, provider or cloud calls."""

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import FastAPI

from app.api import internal_recovery
from app.core.config import Settings
from app.core.service_boundary import authenticate, private_origin
from app.voice import scheduled
from app.voice.managed import same_lease


@pytest.mark.parametrize("value", ["http://parser.example", "https://secret@parser.example",
                                  "https://parser.example?key=secret", "https://parser.example/path"])
def test_service_origin_refuses_insecure_or_credential_urls(value):
    with pytest.raises(ValueError):
        private_origin(value)


def test_stale_lease_cannot_commit_even_if_operation_phase_matches():
    now = datetime.now(UTC)
    assert same_lease(now.replace(tzinfo=None), now)
    assert not same_lease(now + timedelta(seconds=45), now)
    assert not same_lease(None, now)


@pytest.mark.asyncio
async def test_recovery_endpoint_is_private_even_in_development(monkeypatch):
    token = "r" * 40
    monkeypatch.setattr(internal_recovery, "get_settings", lambda: Settings(
        _env_file=None, recovery_service_token=token))
    recover = AsyncMock(return_value={"next_at": None})
    monkeypatch.setattr(internal_recovery, "recover_session", recover)
    app = FastAPI()
    app.include_router(internal_recovery.router)
    key = uuid.uuid4()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                                base_url="http://test") as client:
        assert (await client.post(f"/internal/voice/recovery/{key}")).status_code == 403
        recover.assert_not_awaited()
        response = await client.post(f"/internal/voice/recovery/{key}",
                                     headers={"Authorization": "Bearer " + token})
        assert response.status_code == 200
        assert recover.await_args.args[2] == key


@pytest.mark.asyncio
async def test_bounded_handlers_are_scoped_and_failure_is_not_swallowed(monkeypatch):
    target = uuid.uuid4()
    calls = []
    for name in ("recover_once", "process_events", "mark_expired_provider_calls"):
        async def handler(*args, target=None):
            calls.append(target)
        monkeypatch.setattr(scheduled, name, handler)
    last = AsyncMock(side_effect=RuntimeError("synthetic outage"))
    monkeypatch.setattr(scheduled, "recover_managed", last)
    with pytest.raises(RuntimeError):
        await scheduled.recover_session(None, Settings(_env_file=None), target)
    assert calls == [target] * 3
    assert last.await_args.kwargs == {"target": target}


@pytest.mark.parametrize("healthy,code", [(False, 503), (True, 200)])
def test_scheduled_readiness_requires_scheduler_even_if_old_daemon_looks_healthy(
    monkeypatch, healthy, code,
):
    from types import SimpleNamespace

    from fastapi.testclient import TestClient

    from app import main
    from app.ops import readiness
    from app.voice import scheduler_client

    monkeypatch.setattr(main, "get_settings", lambda: Settings(_env_file=None,
        environment="development", voice_recovery_mode="scheduled"))
    monkeypatch.setattr(scheduler_client, "scheduler_request", AsyncMock(return_value=healthy))
    monkeypatch.setattr(readiness, "dependencies_ready", AsyncMock(return_value=True))
    app = main.create_app()
    app.state.exception_sink = SimpleNamespace(failed=False)
    app.state.voice_recovery_ready = True
    app.state.voice_recovery_task = SimpleNamespace(done=lambda: False)
    assert TestClient(app).get("/ready").status_code == code


@pytest.mark.parametrize("headers,secret", [
    ([], "s" * 40),
    ([(b"authorization", b"Bearer wrong")], "s" * 40),
    ([(b"authorization", b"Bearer " + b"s" * 40)] * 2, "s" * 40),
    ([(b"authorization", b"Bearer short")], "short"),
])
def test_shared_service_auth_fails_closed(headers, secret):
    from fastapi import HTTPException, Request

    with pytest.raises(HTTPException) as error:
        authenticate(Request({"type": "http", "headers": headers}), secret)
    assert error.value.status_code == 403


def test_shared_origin_normalizes_only_bare_https_origin():
    assert private_origin("https://scheduler.example/") == "https://scheduler.example"
