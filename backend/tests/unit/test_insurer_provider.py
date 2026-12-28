import asyncio
import json
from datetime import UTC, datetime, timedelta

import pytest

from app.ops.insurer_provider import (
    InsurerEvidenceService,
    NetworkRequest,
    ProviderPolicy,
    ProviderUnavailableError,
    QuoteRequest,
)

NOW = datetime(2026, 12, 26, 12, tzinfo=UTC)
IDENTITY = {"provider_id": "fixture", "insurer_id": "insurer", "product_id": "product"}
NETWORK = NetworkRequest(**IDENTITY, hospital_branch_id="branch-1", location_code="city-1")
QUOTE = QuoteRequest(**IDENTITY, age_years=32, location_code="city-1",
                     cover_paise=50_000_000, term_years=1)
POLICY = ProviderPolicy("fixture", frozenset({"insurer.example"}),
                        frozenset({("insurer", "product")}))


class FixtureAdapter:
    def __init__(self) -> None:
        self.network_calls = 0
        self.quote_calls = 0
        self.changes: dict[str, object] = {}
        self.fail = False
        self.delay = 0.0

    async def respond(self, request: NetworkRequest | QuoteRequest, **fields: object) -> str:
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.fail:
            raise OSError("sensitive provider detail")
        data = {
            "request": request.model_dump(),
            "source_url": "https://insurer.example/verified",
            "verified_at": NOW.isoformat(),
            "valid_until": (NOW + timedelta(minutes=10)).isoformat(),
            **fields,
            **self.changes,
        }
        return json.dumps(data)

    async def network(self, request: NetworkRequest) -> str:
        self.network_calls += 1
        return await self.respond(request, cashless_status="available", restrictions=[])

    async def quote(self, request: QuoteRequest) -> str:
        self.quote_calls += 1
        return await self.respond(request, quote_reference="fixture-quote", currency="INR",
                                  total_premium_paise=1_500_000, taxes_included=True)


def service(adapter: FixtureAdapter, policy: ProviderPolicy = POLICY) -> InsurerEvidenceService:
    return InsurerEvidenceService(adapter, policy, clock=lambda: NOW)


@pytest.mark.asyncio
async def test_valid_evidence_is_bound_to_request_and_inr_paise() -> None:
    adapter = FixtureAdapter()
    network = await service(adapter).network(NETWORK)
    quote = await service(adapter).quote(QUOTE, consent_granted=True)
    assert network.request == NETWORK and network.cashless_status == "available"
    assert quote.request == QUOTE and quote.total_premium_paise == 1_500_000
    assert quote.verified_at == NOW and quote.taxes_included


@pytest.mark.asyncio
@pytest.mark.parametrize("changes", [
    {"source_url": "http://insurer.example/verified"},
    {"source_url": "https://insurer.example.evil.test/verified"},
    {"source_url": "https://user@insurer.example/verified"},
    {"source_url": "https://insurer.example/verified?token=secret"},
    {"source_url": "https://insurer.example/verified\n"},
    {"verified_at": (NOW + timedelta(seconds=1)).isoformat()},
    {"verified_at": (NOW - timedelta(minutes=16)).isoformat()},
    {"valid_until": NOW.isoformat()},
    {"request": {**NETWORK.model_dump(), "hospital_branch_id": "branch-2"}},
])
async def test_network_rejects_stale_untrusted_or_mismatched_evidence(
    changes: dict[str, object],
) -> None:
    adapter = FixtureAdapter()
    adapter.changes = changes
    with pytest.raises(ProviderUnavailableError):
        await service(adapter).network(NETWORK)


@pytest.mark.asyncio
@pytest.mark.parametrize("changes", [
    {"taxes_included": False}, {"total_premium_paise": -1}, {"total_premium_paise": "100"},
    {"verified_at": (NOW - timedelta(minutes=6)).isoformat()},
    {"request": {**QUOTE.model_dump(), "age_years": 33}},
])
async def test_quote_rejects_invalid_or_mismatched_evidence(changes: dict[str, object]) -> None:
    adapter = FixtureAdapter()
    adapter.changes = changes
    with pytest.raises(ProviderUnavailableError):
        await service(adapter).quote(QUOTE, consent_granted=True)


@pytest.mark.asyncio
async def test_consent_and_provider_scope_checked_before_dispatch() -> None:
    adapter = FixtureAdapter()
    with pytest.raises(PermissionError):
        await service(adapter).quote(QUOTE, consent_granted=False)
    unauthorized = NetworkRequest(**{**NETWORK.model_dump(), "product_id": "other"})
    with pytest.raises(ProviderUnavailableError):
        await service(adapter).network(unauthorized)
    assert adapter.network_calls == adapter.quote_calls == 0


@pytest.mark.parametrize("timeout", [0, -1, float("nan"), float("inf"), 31])
def test_invalid_timeout_is_rejected(timeout: float) -> None:
    with pytest.raises(ValueError, match="policy"):
        ProviderPolicy("fixture", POLICY.source_hosts, POLICY.authorized_products,
                       timeout_seconds=timeout)


@pytest.mark.asyncio
async def test_timeout_and_provider_errors_do_not_expose_details() -> None:
    adapter = FixtureAdapter()
    adapter.delay = 1
    short_policy = ProviderPolicy("fixture", POLICY.source_hosts, POLICY.authorized_products,
                                  timeout_seconds=0.01)
    with pytest.raises(ProviderUnavailableError, match="unavailable"):
        await service(adapter, short_policy).network(NETWORK)
    adapter.delay = 0
    adapter.fail = True
    with pytest.raises(ProviderUnavailableError, match="unavailable") as error:
        await service(adapter).quote(QUOTE, consent_granted=True)
    assert "sensitive" not in str(error.value)
