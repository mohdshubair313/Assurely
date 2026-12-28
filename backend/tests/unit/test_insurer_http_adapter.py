import asyncio
import json
from dataclasses import replace
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from pydantic import SecretStr

from app.ops.insurer_http_adapter import HttpInsurerAdapter, HttpProviderConfig
from app.ops.insurer_provider import (
    InsurerEvidenceService,
    NetworkRequest,
    ProviderPolicy,
    ProviderUnavailableError,
    QuoteRequest,
)

NOW = datetime(2026, 12, 26, 12, tzinfo=UTC)
HOST = "insurer.example.com"
TOKEN = "synthetic-" + "x" * 32
CONFIG = HttpProviderConfig(
    provider_id="fixture",
    network_url=f"https://{HOST}/v1/network",
    quote_url=f"https://{HOST}/v1/quote",
    allowed_hosts=frozenset({HOST}),
    bearer_token=SecretStr(TOKEN),
)
IDENTITY = {"provider_id": "fixture", "insurer_id": "insurer", "product_id": "product"}
NETWORK = NetworkRequest(**IDENTITY, hospital_branch_id="branch", location_code="city")
QUOTE = QuoteRequest(**IDENTITY, age_years=32, location_code="city",
                     cover_paise=50_000_000, term_years=1)


class Chunks(httpx.AsyncByteStream):
    def __init__(self, chunks: list[bytes], delay: float = 0) -> None:
        self.chunks = chunks
        self.delay = delay

    async def __aiter__(self):
        for chunk in self.chunks:
            if self.delay:
                await asyncio.sleep(self.delay)
            yield chunk


@pytest.mark.parametrize("endpoint", [
    "http://insurer.example.com/v1/network",
    "https://insurer.example.com.evil.org/v1/network",
    "https://user@insurer.example.com/v1/network",
    "https://insurer.example.com:443/v1/network",
    "https://insurer.example.com/v1/../network",
    "https://insurer.example.com/v1/%2e%2e/network",
    "https://insurer.example.com/v1/network?secret=x",
    "https://insurer.example.com/v1/network#fragment",
    "https://127.0.0.1/v1/network",
    "https://metadata.google.internal/v1/network",
])
def test_rejects_unapproved_or_ambiguous_endpoints(endpoint: str) -> None:
    with pytest.raises(ValueError):
        replace(CONFIG, network_url=endpoint)


def test_token_is_not_in_repr_and_configuration_is_bounded() -> None:
    assert TOKEN not in repr(CONFIG)
    for token in ("short", "x" * 31 + "\n", "x" * 32 + " "):
        with pytest.raises(ValueError):
            replace(CONFIG, bearer_token=SecretStr(token))
    for timeout in (0, float("nan"), float("inf"), 31):
        with pytest.raises(ValueError):
            replace(CONFIG, timeout_seconds=timeout)


@pytest.mark.asyncio
async def test_http_transport_integrates_with_evidence_validation() -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        assert request.headers["Authorization"] == "Bearer " + TOKEN
        assert request.headers["Accept-Encoding"] == "identity"
        payload = json.loads(request.content)
        result = {
            "request": payload,
            "source_url": f"https://{HOST}/evidence",
            "verified_at": NOW.isoformat(),
            "valid_until": (NOW + timedelta(minutes=3)).isoformat(),
        }
        if request.url.path == "/v1/network":
            result.update({"cashless_status": "available", "restrictions": []})
        else:
            result.update({"quote_reference": "fixture", "currency": "INR",
                           "total_premium_paise": 120_000, "taxes_included": True})
        return httpx.Response(200, headers={"Content-Type": "application/json"},
                              stream=Chunks([json.dumps(result).encode()]))

    adapter = HttpInsurerAdapter(CONFIG, transport=httpx.MockTransport(handler))
    policy = ProviderPolicy("fixture", frozenset({HOST}), frozenset({("insurer", "product")}))
    service = InsurerEvidenceService(adapter, policy, clock=lambda: NOW)
    assert (await service.network(NETWORK)).cashless_status == "available"
    assert (await service.quote(QUOTE, consent_granted=True)).total_premium_paise == 120_000
    assert [request.url.path for request in requests] == ["/v1/network", "/v1/quote"]
    with pytest.raises(PermissionError):
        await service.quote(QUOTE, consent_granted=False)
    assert len(requests) == 2


@pytest.mark.asyncio
@pytest.mark.parametrize(("status", "headers", "chunks"), [
    (302, {"Location": "https://other.example.com/collect"}, [b"secret"]),
    (401, {"Content-Type": "application/json"}, [b"secret"]),
    (200, {"Content-Type": "text/html"}, [b"secret"]),
    (200, {"Content-Type": "application/json", "Content-Encoding": "gzip"}, [b"secret"]),
    (200, {"Content-Type": "application/json", "Content-Length": "65537"}, [b"secret"]),
    (200, {"Content-Type": "application/json"}, [b"x" * 32768, b"x" * 32769]),
])
async def test_rejects_redirects_errors_and_oversized_streams(
    status: int, headers: dict[str, str], chunks: list[bytes],
) -> None:
    calls = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(status, headers=headers, stream=Chunks(chunks))

    adapter = HttpInsurerAdapter(CONFIG, transport=httpx.MockTransport(handler))
    with pytest.raises(ProviderUnavailableError) as error:
        await adapter.network(NETWORK)
    assert calls == 1
    assert "secret" not in str(error.value) and TOKEN not in str(error.value)


@pytest.mark.asyncio
async def test_timeout_covers_stream_and_no_retry_occurs() -> None:
    calls = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(200, headers={"Content-Type": "application/json"},
                              stream=Chunks([b"{}"], delay=1))

    config = replace(CONFIG, timeout_seconds=0.01)
    adapter = HttpInsurerAdapter(config, transport=httpx.MockTransport(handler))
    with pytest.raises(ProviderUnavailableError):
        await adapter.quote(QUOTE)
    assert calls == 1


@pytest.mark.asyncio
async def test_wrong_provider_is_never_dispatched() -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        pytest.fail("Unexpected network dispatch")

    adapter = HttpInsurerAdapter(CONFIG, transport=httpx.MockTransport(handler))
    wrong = NetworkRequest(**{**NETWORK.model_dump(), "provider_id": "other"})
    with pytest.raises(ProviderUnavailableError):
        await adapter.network(wrong)
