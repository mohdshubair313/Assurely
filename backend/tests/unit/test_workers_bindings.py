from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest

from app.core.rate_limiter import RateLimiter, RateLimitExceededError
from app.core.workers_context import workers_bindings, workers_scope
from app.core.workers_quota import quota_request
from app.policy_assistant.pdf_runtime import process_pdf_async


def binding_env(name, receipt):
    stub = SimpleNamespace(fetch=AsyncMock(return_value=SimpleNamespace(
        ok=True, json=AsyncMock(return_value=receipt))))
    namespace = SimpleNamespace(get=Mock(return_value=stub),
                                idFromName=Mock(side_effect=lambda value: value),
                                newUniqueId=Mock(return_value="synthetic-object"))
    return SimpleNamespace(**{name: namespace}), stub


@pytest.mark.asyncio
async def test_pdf_binding_preserves_page_order_and_original_bytes():
    pages = ["SYNTHETIC first page source citation.", "SYNTHETIC second page source citation."]
    result = {"state": "ready", "failure": None, "pages": pages}
    env, stub = binding_env("PDF", result)
    local = Mock(side_effect=AssertionError("Threads must not run in Workers"))
    with workers_scope(env):
        assert await process_pdf_async(b"%PDF-synthetic", local_processor=local) == result
    assert workers_bindings() is None
    local.assert_not_called()
    assert stub.fetch.call_args.kwargs["body"] == b"%PDF-synthetic"


@pytest.mark.asyncio
@pytest.mark.parametrize("receipt", [
    {"state": "ready", "failure": None, "pages": []},
    {"state": "ready", "failure": None, "pages": ["x"]},
    {"state": "ready", "failure": None, "pages": ["a" * 200001]},
    {"state": "ready", "failure": None, "pages": ["a" * 20] * 101},
    {"state": "ready", "failure": None, "pages": [1]},
    {"state": "failed", "failure": "unexpected", "pages": []},
    {"state": "failed", "failure": "page_limit", "pages": ["unexpected"]},
])
async def test_invalid_pdf_receipts_fail_closed(receipt):
    env, _ = binding_env("PDF", receipt)
    with workers_scope(env):
        result = await process_pdf_async(b"%PDF-synthetic")
    assert result == {"state": "failed", "failure": "processing_failed", "pages": []}


@pytest.mark.asyncio
async def test_pdf_missing_binding_and_timeout_do_not_fall_back_to_local():
    local = Mock(side_effect=AssertionError("No local fallback"))
    with workers_scope(SimpleNamespace()):
        assert (await process_pdf_async(b"%PDF-synthetic", local_processor=local))["failure"] == (
            "processing_failed")
    env, stub = binding_env("PDF", {})
    stub.fetch.side_effect = TimeoutError
    with workers_scope(env):
        assert (await process_pdf_async(b"%PDF-synthetic", local_processor=local))["failure"] == (
            "processing_timeout")
    local.assert_not_called()


def quota_receipt(**changes):
    return {"allowed": True, "calls_used_minute": 1, "calls_remaining_minute": 1,
            "tokens_used_session": 80, "tokens_remaining_session": 20,
            "retry_after_seconds": 5, **changes}


@pytest.mark.asyncio
async def test_quota_stats_are_shared_and_identifiers_are_hashed():
    env, stub = binding_env("QUOTAS", quota_receipt())
    limiter = RateLimiter()
    with workers_scope(env):
        await limiter.check_call_limit("synthetic-customer-session")
        stats = await limiter.get_stats("synthetic-customer-session")
    assert stats["tokens_used_session"] == 80
    assert env.QUOTAS.idFromName.call_args.args[0] != "synthetic-customer-session"
    assert len(env.QUOTAS.idFromName.call_args.args[0]) == 64
    assert "synthetic-customer-session" not in stub.fetch.call_args.kwargs["body"]
    assert limiter._memory_backend.session_tokens == {}


@pytest.mark.asyncio
@pytest.mark.parametrize("receipt", [{}, quota_receipt(allowed=1),
                                  quota_receipt(tokens_used_session=-1)])
async def test_quota_invalid_receipts_never_become_isolate_memory(receipt):
    env, _ = binding_env("QUOTAS", receipt)
    limiter = RateLimiter()
    with workers_scope(env), pytest.raises(RateLimitExceededError) as error:
        await limiter.check_call_limit("synthetic")
    assert error.value.reason == "rate_limit_storage_unavailable"
    assert limiter._memory_backend.call_windows == {}


@pytest.mark.asyncio
async def test_quota_rejects_over_budget_and_binding_failure():
    env, stub = binding_env("QUOTAS", quota_receipt(allowed=False))
    limiter = RateLimiter()
    with workers_scope(env), pytest.raises(RateLimitExceededError) as error:
        await limiter.record_tokens("synthetic", 80)
    assert error.value.reason == "session_tokens_exceeded"
    stub.fetch.side_effect = OSError("synthetic outage")
    with workers_scope(env), pytest.raises(RateLimitExceededError) as error:
        await limiter.check_call_limit("synthetic")
    assert error.value.reason == "rate_limit_storage_unavailable"


@pytest.mark.asyncio
async def test_quota_health_requires_actual_storage_receipt():
    env, _ = binding_env("QUOTAS", {"ready": True})
    assert await quota_request(env, "readiness", "health") == {"ready": True}
