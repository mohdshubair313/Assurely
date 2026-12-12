"""Managed Vaani lifecycle, separate from direct dispatch. No automatic POST retries.

Contract: official SDK 0.3.1 resources/sessions.py, inspected 2026-11-08.
Provider master/session tokens remain server-side. Live acceptance is still required.
"""

import logging
import re
import uuid
from datetime import UTC, datetime
from typing import Any, Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, SecretStr, ValidationError, field_validator

from app.voice.dialogue import TEST_GREETING
from app.voice.vaani import ROOM_PATTERN, VaaniError, VaaniVoiceProvider, trusted_url

# Exact WebRTC endpoints, including the host returned by Vaani's managed connect API.
MANAGED_RTC_HOSTS = {
    "server.vaanivoice.ai",
    "rtc.vaanivoice.ai",
    "livekit.vaanivoice.ai",
    "livekit.vaaniresearch.com",
}
_DNS_HOST = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}")


class ManagedEndpointError(VaaniError):
    """Only the restricted exception sink should expose this diagnosis."""

    def __init__(self, reason: str, hostname: str | None = None) -> None:
        super().__init__("connection_host")
        self.reason = reason
        self.hostname = hostname


def managed_connection_url(value: str) -> str:
    try:
        url = urlsplit(value)
        port = url.port
    except ValueError:
        raise ManagedEndpointError("malformed_url") from None
    if url.username is not None or url.password is not None:
        raise ManagedEndpointError("credentials_in_url")
    host = url.hostname or ""
    dns_name = host if len(host) <= 253 and _DNS_HOST.fullmatch(host) else None
    if url.scheme in ("http", "ws"):
        raise ManagedEndpointError("insecure_scheme", dns_name)
    if not url.scheme:
        raise ManagedEndpointError("missing_scheme", dns_name)
    if url.scheme not in ("wss", "https"):
        raise ManagedEndpointError("unexpected_scheme", dns_name)
    if port not in (None, 443):
        raise ManagedEndpointError("unexpected_port")
    if url.query or url.fragment:
        raise ManagedEndpointError("query_or_fragment")
    # LiveKit normalizes HTTPS to WSS. Return a single secure form to the browser.
    canonical_url = url._replace(scheme="wss").geturl()
    if not trusted_url(canonical_url, MANAGED_RTC_HOSTS):
        raise ManagedEndpointError("hostname_not_allowlisted", dns_name)
    return canonical_url


class ManagedURLFilter(logging.Filter):
    """The official status contract embeds a session credential in its URL path."""

    def filter(self, record: logging.LogRecord) -> bool:
        if "/api/webrtc/session/status/" in record.getMessage():
            record.msg, record.args = "Managed voice status request [credential redacted]", ()
        return True


logging.getLogger("httpx").addFilter(ManagedURLFilter())


class ManagedSession(BaseModel):
    model_config = ConfigDict(extra="ignore")
    session_token: SecretStr = Field(min_length=20, max_length=8192)
    expires_at: datetime

    @field_validator("expires_at", mode="before")
    @classmethod
    def _parse_iso_datetime(cls, value: Any) -> datetime:
        if isinstance(value, datetime):
            parsed = value
        elif isinstance(value, str):
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        else:
            raise ValueError("Invalid expires_at timestamp")
        return parsed.replace(tzinfo=UTC) if parsed.tzinfo is None else parsed.astimezone(UTC)


class ManagedStatus(BaseModel):
    model_config = ConfigDict(extra="ignore")
    status: Literal["created", "agent_ready", "active", "reconnecting", "ended", "expired"]
    room_name: str = Field(pattern=ROOM_PATTERN)
    agent_id: uuid.UUID


class ManagedConnection(BaseModel):
    model_config = ConfigDict(extra="ignore")
    lk_url: str = Field(max_length=2048)
    lk_token: SecretStr = Field(min_length=20, max_length=8192)
    room_name: str = Field(pattern=ROOM_PATTERN)


class ManagedVaaniProvider(VaaniVoiceProvider):
    async def create(self, reference: uuid.UUID, cap: int) -> ManagedSession:
        if not 60 <= cap <= 1800:
            raise VaaniError("duration_contract")
        try:
            agent = uuid.UUID(self.settings.vaani_agent_id)
            return ManagedSession.model_validate(
                await self._request(
                    "POST",
                    "/api/webrtc/session/create",
                    {
                        "agent_id": str(agent),
                        "ui_type": "widget",
                        "grace_period": 20,
                        "session_ttl": cap,
                        "initial_message": TEST_GREETING,
                        "metadata": {"assurely_voice_reference": str(reference)},
                    },
                )
            )
        except (ValidationError, ValueError):
            raise VaaniError("managed_create_contract") from None

    async def status(self, token: SecretStr) -> ManagedStatus:
        # This endpoint embeds a credential. Never log the URL, response or exception body.
        value = token.get_secret_value()
        if (
            not value
            or len(value) > 8192
            or any(
                c not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_."
                for c in value
            )
        ):
            raise VaaniError("managed_token_contract")
        try:
            result = ManagedStatus.model_validate(
                await self._request("GET", "/api/webrtc/session/status/" + value)
            )
        except ValidationError:
            raise VaaniError("managed_status_contract") from None
        if str(result.agent_id) != self.settings.vaani_agent_id:
            raise VaaniError("agent_mismatch")
        return result

    async def connect(self, token: SecretStr) -> ManagedConnection:
        try:
            result = ManagedConnection.model_validate(
                await self._request(
                    "POST",
                    "/api/webrtc/session/connect",
                    {"session_token": token.get_secret_value()},
                )
            )
        except ValidationError:
            raise VaaniError("managed_connect_contract") from None
        result.lk_url = managed_connection_url(result.lk_url)
        if any(char.isspace() for char in result.lk_token.get_secret_value()):
            raise VaaniError("managed_connect_contract")
        return result

    async def terminate(self, token: SecretStr) -> ManagedStatus:
        try:
            result = ManagedStatus.model_validate(
                await self._request(
                    "POST",
                    "/api/webrtc/session/disconnect",
                    {"session_token": token.get_secret_value(), "explicit_end": True},
                )
            )
        except ValidationError:
            raise VaaniError("managed_end_contract") from None
        if str(result.agent_id) != self.settings.vaani_agent_id or result.status not in (
            "ended",
            "expired",
        ):
            raise VaaniError("termination_unconfirmed")
        return result
