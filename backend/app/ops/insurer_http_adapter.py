"""Fixed-endpoint HTTP transport for an explicitly authorized insurer adapter.

The operator must supply endpoints, an approved host list and a server-side token.
Network egress controls must also prevent DNS rebinding and private-network access.
No retries are made, since a quote request may have side effects.
"""
from __future__ import annotations

import asyncio
import ipaddress
import math
import re
from dataclasses import dataclass, field
from urllib.parse import urlsplit

import httpx
from pydantic import SecretStr

from app.ops.insurer_provider import (
    NetworkRequest,
    ProviderUnavailableError,
    QuoteRequest,
)

MAX_RESPONSE_BYTES = 65_536
HOST_LABEL = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
ENDPOINT_PATH = re.compile(r"^/[a-zA-Z0-9_./-]+$")


def valid_public_hostname(host: str) -> bool:
    if not host or len(host) > 253 or host != host.lower():
        return False
    labels = host.split(".")
    if len(labels) < 2 or not all(HOST_LABEL.fullmatch(label) for label in labels):
        return False
    if labels[-1] in {"localhost", "local", "internal", "test", "invalid"}:
        # Reserved names are unsuitable for live provider endpoints.
        return False
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return not labels[-1].isdigit()
    return False


def validate_endpoint(endpoint: str, hosts: frozenset[str]) -> None:
    try:
        parsed = urlsplit(endpoint)
        host = parsed.hostname
        valid = (
            parsed.scheme == "https"
            and host is not None
            and valid_public_hostname(host)
            and host in hosts
            and parsed.netloc == host
            and not parsed.query
            and not parsed.fragment
            and bool(ENDPOINT_PATH.fullmatch(parsed.path))
            and all(segment not in {".", ".."} for segment in parsed.path.split("/"))
            and not any(ord(char) < 32 or char == "\\" for char in endpoint)
        )
    except ValueError:
        valid = False
    if not valid:
        raise ValueError("Insurer endpoint must use an approved fixed HTTPS host and path.")


@dataclass(frozen=True)
class HttpProviderConfig:
    provider_id: str
    network_url: str
    quote_url: str
    allowed_hosts: frozenset[str]
    bearer_token: SecretStr = field(repr=False)
    timeout_seconds: float = 5

    def __post_init__(self) -> None:
        token = self.bearer_token.get_secret_value()
        if (
            not re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", self.provider_id)
            or not self.allowed_hosts
            or not all(valid_public_hostname(host) for host in self.allowed_hosts)
            or not re.fullmatch(r"[!-~]{32,4096}", token)
            or not math.isfinite(self.timeout_seconds)
            or not 0 < self.timeout_seconds <= 30
        ):
            raise ValueError("Invalid insurer HTTP configuration.")
        validate_endpoint(self.network_url, self.allowed_hosts)
        validate_endpoint(self.quote_url, self.allowed_hosts)


class HttpInsurerAdapter:
    def __init__(
        self, config: HttpProviderConfig, *, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        self.config = config
        # Transport injection supports local tests. Production uses verified TLS.
        self._transport = transport

    async def _post(self, endpoint: str, request: NetworkRequest | QuoteRequest) -> bytes:
        if request.provider_id != self.config.provider_id:
            raise ProviderUnavailableError("Provider is not configured.")
        try:
            async with asyncio.timeout(self.config.timeout_seconds):
                async with httpx.AsyncClient(
                    transport=self._transport,
                    timeout=self.config.timeout_seconds,
                    follow_redirects=False,
                    trust_env=False,
                ) as client:
                    headers = {
                        "Authorization": "Bearer " + self.config.bearer_token.get_secret_value(),
                        "Accept": "application/json",
                        "Accept-Encoding": "identity",
                    }
                    async with client.stream(
                        "POST", endpoint, headers=headers, json=request.model_dump(mode="json"),
                        follow_redirects=False,
                    ) as response:
                        if response.status_code != 200:
                            raise ValueError("Unexpected provider status")
                        content_type = response.headers.get("content-type", "").split(";")[0]
                        if content_type.strip().lower() != "application/json":
                            raise ValueError("Unexpected provider content type")
                        encoding = response.headers.get("content-encoding", "identity").lower()
                        if encoding != "identity":
                            raise ValueError("Unexpected provider encoding")
                        size = response.headers.get("content-length")
                        if size is not None and (
                            not size.isascii() or not size.isdigit()
                            or int(size) > MAX_RESPONSE_BYTES
                        ):
                            raise ValueError("Invalid provider response size")
                        body = bytearray()
                        async for chunk in response.aiter_raw(chunk_size=8192):
                            if len(body) + len(chunk) > MAX_RESPONSE_BYTES:
                                raise ValueError("Provider response exceeds limit")
                            body.extend(chunk)
                        return bytes(body)
        except Exception:
            # Never expose upstream response bodies, headers, tokens or request data.
            raise ProviderUnavailableError("Provider transport is unavailable.") from None

    async def network(self, request: NetworkRequest) -> bytes:
        return await self._post(self.config.network_url, request)

    async def quote(self, request: QuoteRequest) -> bytes:
        return await self._post(self.config.quote_url, request)
