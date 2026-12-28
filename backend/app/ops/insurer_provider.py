"""Validate authorized insurer responses before they can be shown as current evidence.

Provider-specific transports must be supplied by an operator. This module does not
discover providers, send data to arbitrary URLs, or infer coverage from examples.
"""
from __future__ import annotations

import asyncio
import math
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal, Protocol, TypeVar
from urllib.parse import urlsplit

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field


class ProviderModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)


class Identifier(ProviderModel):
    provider_id: str = Field(min_length=1, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")
    insurer_id: str = Field(min_length=1, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")
    product_id: str = Field(min_length=1, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")


class NetworkRequest(Identifier):
    hospital_branch_id: str = Field(min_length=1, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")
    location_code: str = Field(min_length=1, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")


class QuoteRequest(Identifier):
    age_years: int = Field(ge=0, le=120)
    location_code: str = Field(min_length=1, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")
    cover_paise: int = Field(gt=0, le=100_000_000_000)
    term_years: int = Field(ge=1, le=100)


class Evidence(ProviderModel):
    source_url: str = Field(min_length=1, max_length=2048)
    verified_at: AwareDatetime
    valid_until: AwareDatetime


class NetworkEvidence(Evidence):
    request: NetworkRequest
    cashless_status: Literal["available", "unavailable", "unknown"]
    restrictions: tuple[Annotated[str, Field(min_length=1, max_length=500)], ...] = Field(
        default_factory=tuple, max_length=20
    )


class QuoteEvidence(Evidence):
    request: QuoteRequest
    quote_reference: str = Field(min_length=1, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")
    currency: Literal["INR"]
    total_premium_paise: int = Field(gt=0, le=100_000_000_000)
    taxes_included: Literal[True]


class InsurerAdapter(Protocol):
    async def network(self, request: NetworkRequest) -> object: ...

    async def quote(self, request: QuoteRequest) -> object: ...


@dataclass(frozen=True)
class ProviderPolicy:
    provider_id: str
    source_hosts: frozenset[str]
    authorized_products: frozenset[tuple[str, str]]
    network_max_age: timedelta = timedelta(minutes=15)
    quote_max_age: timedelta = timedelta(minutes=5)
    timeout_seconds: float = 5

    def __post_init__(self) -> None:
        if (not self.provider_id or not self.source_hosts or not self.authorized_products
                or not math.isfinite(self.timeout_seconds) or not 0 < self.timeout_seconds <= 30
                or self.network_max_age <= timedelta(0) or self.quote_max_age <= timedelta(0)):
            raise ValueError("Invalid provider policy")
        if any(not host or host != host.lower() or "/" in host or ":" in host
               for host in self.source_hosts):
            raise ValueError("Invalid provider source host")


class ProviderUnavailableError(Exception):
    """No usable current provider evidence is available."""


EvidenceType = TypeVar("EvidenceType", bound=Evidence)


def decode_evidence(model: type[EvidenceType], raw: object) -> EvidenceType:
    """Accept bounded JSON responses or an already parsed, typed provider model."""
    if isinstance(raw, (bytes, str)):
        if len(raw) > 65_536:
            raise ProviderUnavailableError("Provider evidence is unavailable.")
        return model.model_validate_json(raw)
    return model.model_validate(raw)


class InsurerEvidenceService:
    def __init__(
        self,
        adapter: InsurerAdapter,
        policy: ProviderPolicy,
        clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self.adapter = adapter
        self.policy = policy
        self.clock = clock

    def _check_evidence(self, evidence: Evidence, max_age: timedelta) -> None:
        now = self.clock()
        try:
            source = urlsplit(evidence.source_url)
            valid_source = (
                source.scheme == "https"
                and source.hostname in self.policy.source_hosts
                and source.netloc == source.hostname
                and not source.query
                and not source.fragment
                and not any(ord(char) < 32 or char == "\\" for char in evidence.source_url)
            )
        except ValueError:
            valid_source = False
        if (
            not valid_source
            or now.tzinfo is None
            or evidence.verified_at > now
            or now - evidence.verified_at > max_age
            or evidence.valid_until <= now
            or evidence.valid_until <= evidence.verified_at
        ):
            raise ProviderUnavailableError("Provider evidence is unavailable or expired.")

    async def network(self, request: NetworkRequest) -> NetworkEvidence:
        if (request.provider_id != self.policy.provider_id
                or (request.insurer_id, request.product_id) not in self.policy.authorized_products):
            raise ProviderUnavailableError("Provider is not configured.")
        try:
            async with asyncio.timeout(self.policy.timeout_seconds):
                raw = await self.adapter.network(request)
            result = decode_evidence(NetworkEvidence, raw)
            if result.request != request:
                raise ProviderUnavailableError("Provider evidence does not match the request.")
            self._check_evidence(result, self.policy.network_max_age)
            return result
        except Exception:
            # Provider exceptions can contain credentials or private request data.
            raise ProviderUnavailableError("Provider evidence is unavailable.") from None

    async def quote(self, request: QuoteRequest, *, consent_granted: bool) -> QuoteEvidence:
        if consent_granted is not True:
            raise PermissionError("Explicit quote processing consent is required.")
        if (request.provider_id != self.policy.provider_id
                or (request.insurer_id, request.product_id) not in self.policy.authorized_products):
            raise ProviderUnavailableError("Provider is not configured.")
        try:
            async with asyncio.timeout(self.policy.timeout_seconds):
                raw = await self.adapter.quote(request)
            result = decode_evidence(QuoteEvidence, raw)
            if result.request != request:
                raise ProviderUnavailableError("Provider evidence does not match the request.")
            self._check_evidence(result, self.policy.quote_max_age)
            return result
        except Exception:
            raise ProviderUnavailableError("Provider evidence is unavailable.") from None
