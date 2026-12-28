"""Contract tests for /v1/scenario-history HTTP boundary and safe error mapping."""
from __future__ import annotations

import uuid
from typing import Any
from unittest.mock import AsyncMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.v1 import scenario_history as api
from app.core.security import require_authenticated_user_id
from app.ops.scenario_history import HistoryError

OWNER = uuid.UUID("11111111-1111-4111-8111-111111111111")
KEY = uuid.UUID("22222222-2222-4222-8222-222222222222")
ENTRY_ID = uuid.UUID("33333333-3333-4333-8333-333333333333")


def _sample_upsert(**overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "action": "upsert",
        "request_key": str(KEY),
        "expected_revision": 0,
        "entry": {
            "id": str(ENTRY_ID),
            "value": {
                "label": "Fictional sample",
                "scenario": {
                    "version": 1,
                    "bill": 500000,
                    "nonPayable": 10000,
                    "deductible": 25000,
                    "copay": 10.0,
                    "remaining": 1000000,
                    "premium": 18000,
                },
                "comparison": {
                    "premium": "24000",
                    "nonPayable": "10000",
                    "deductible": "0",
                    "copay": "0",
                    "remaining": "1000000",
                },
            },
        },
    }
    body.update(overrides)
    return body


def _client() -> TestClient:
    app = FastAPI()
    app.include_router(api.router, prefix="/v1")
    app.dependency_overrides[require_authenticated_user_id] = lambda: OWNER
    return TestClient(app)


class _DummySessionCtx:
    async def __aenter__(self) -> _DummySessionCtx:
        return self

    async def __aexit__(self, *_: object) -> None:
        return None

    def begin(self) -> _DummySessionCtx:
        return self


def test_get_requires_consent_returns_403_and_safe_detail() -> None:
    with (
        patch.object(api, "AsyncSessionLocal", return_value=_DummySessionCtx()),
        patch.object(
            api, "read_owner_history", AsyncMock(side_effect=HistoryError("consent_required"))
        ),
    ):
        resp = _client().get("/v1/scenario-history")
    assert resp.status_code == 403
    assert resp.json() == {"detail": "Scenario history storage consent is required."}


def test_mutation_rejects_injected_owner_id_and_oversized_body() -> None:
    client = _client()
    resp = client.post(
        "/v1/scenario-history/mutations", json=_sample_upsert(owner_id=str(uuid.uuid4()))
    )
    assert resp.status_code == 422

    huge = client.post(
        "/v1/scenario-history/mutations",
        content=b"{" + b" " * (api.MAX_BODY_BYTES + 1) + b"}",
        headers={"content-type": "application/json"},
    )
    assert huge.status_code == 413


def test_mutation_maps_conflicts_and_replays_cleanly() -> None:
    replayed = {
        "replayed": True,
        "revision": 2,
        "retention_days": 90,
        "receipt": {"request_key": str(KEY), "resulting_revision": 1},
        "entries": None,
    }
    with (
        patch.object(api, "AsyncSessionLocal", return_value=_DummySessionCtx()),
        patch.object(api, "apply_owner_mutation", AsyncMock(return_value=replayed)) as fn,
    ):
        resp = _client().post("/v1/scenario-history/mutations", json=_sample_upsert())
    assert resp.status_code == 200
    assert resp.json()["replayed"] is True
    assert resp.json()["entries"] is None
    assert fn.await_args is not None
    assert fn.await_args.args[1] == OWNER

    for code, expected_status in [
        ("revision_conflict", 409),
        ("request_conflict", 409),
        ("history_full", 409),
        ("not_found", 404),
        ("storage_unavailable", 503),
    ]:
        with (
            patch.object(api, "AsyncSessionLocal", return_value=_DummySessionCtx()),
            patch.object(
                api, "apply_owner_mutation", AsyncMock(side_effect=HistoryError(code))
            ),
        ):
            err = _client().post("/v1/scenario-history/mutations", json=_sample_upsert())
        assert err.status_code == expected_status


def test_delete_all_uses_verified_owner_even_without_consent() -> None:
    payload = {"revision": 3, "deleted": 2, "retention_days": 90}
    with (
        patch.object(api, "AsyncSessionLocal", return_value=_DummySessionCtx()),
        patch.object(api, "delete_all_owner_history", AsyncMock(return_value=payload)) as fn,
    ):
        resp = _client().delete("/v1/scenario-history")
    assert resp.status_code == 200
    assert resp.json() == payload
    assert fn.await_args is not None
    assert fn.await_args.args[1] == OWNER
