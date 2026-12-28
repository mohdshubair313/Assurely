"""LLM provider clients — Groq, Gemini Flash, and OpenRouter.

Wraps each provider's API behind a common interface so the
fallback_chain can swap between them transparently.

Per HLD/LLD § 1 (free LLM providers):
  - Groq:       fast/cheap for conversational turns, classification
  - Gemini Flash: long-context reasoning for compare_verify and guardrail
  - OpenRouter:  automatic fallback when Groq/Gemini rate-limit mid-session

All calls go through httpx async clients with structured results and timing.
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
import weakref
from dataclasses import dataclass

import httpx

from app.core.config import get_settings

logger = logging.getLogger(__name__)

_LOOP_CLIENTS: weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, httpx.AsyncClient] = (
    weakref.WeakKeyDictionary()
)


def _get_shared_client() -> httpx.AsyncClient:
    """Reuse one pooled AsyncClient per running event loop for TLS/connection reuse."""
    loop = asyncio.get_running_loop()
    client = _LOOP_CLIENTS.get(loop)
    if client is None or client.is_closed:
        client = httpx.AsyncClient(
            limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
            follow_redirects=False,
        )
        _LOOP_CLIENTS[loop] = client
    return client


async def close_shared_clients() -> None:
    """Close pooled HTTP client bound to the current running event loop, if any."""
    loop = asyncio.get_running_loop()
    client = _LOOP_CLIENTS.pop(loop, None)
    if client is not None and not client.is_closed:
        await client.aclose()


def _safe_timeout(timeout: float) -> float:
    return max(0.1, float(timeout))


def _openrouter_referer() -> str:
    configured = os.getenv("OPENROUTER_HTTP_REFERER") or os.getenv("APP_ORIGIN") or ""
    cleaned = configured.strip().strip("'\"")
    if cleaned.startswith("https://") or cleaned.startswith("http://localhost"):
        return cleaned
    return "https://assurely.shubair.in"


class ProviderError(Exception):
    """Base exception for provider failures."""

    def __init__(
        self,
        provider: str,
        message: str,
        status_code: int | None = None,
        is_rate_limit: bool = False,
    ) -> None:
        super().__init__(f"[{provider}] {message}")
        self.provider = provider
        self.status_code = status_code
        self.is_rate_limit = is_rate_limit


class ProviderRateLimitError(ProviderError):
    """Raised when a provider returns 429 Too Many Requests."""

    def __init__(self, provider: str, message: str = "Rate limit reached") -> None:
        super().__init__(provider=provider, message=message, status_code=429, is_rate_limit=True)


class ProviderAuthError(ProviderError):
    """Raised when API key is missing or invalid (401/403)."""

    def __init__(
        self, provider: str, message: str = "Authentication failed / invalid API key"
    ) -> None:
        super().__init__(provider=provider, message=message, status_code=401)


class ProviderUnavailableError(ProviderError):
    """Raised when provider is down, times out, or returns 5xx."""


@dataclass
class LLMResult:
    """Standardized response from any LLM provider."""

    content: str
    provider: str
    model: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    latency_ms: float = 0.0
    finish_reason: str = "stop"


class BaseProvider:
    """Base class for LLM providers."""

    name: str = "base"

    async def call(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float = 0.2,
        max_tokens: int = 2048,
        timeout: float = 30.0,
    ) -> LLMResult:
        raise NotImplementedError


class GroqProvider(BaseProvider):
    """Groq API provider (OpenAI-compatible)."""

    name: str = "groq"
    BASE_URL = "https://api.groq.com/openai/v1/chat/completions"

    def __init__(self, api_key: str | None = None, default_model: str | None = None) -> None:
        settings = get_settings()
        self.api_key = api_key or settings.groq_api_key
        self.default_model = default_model or settings.groq_model

    async def call(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float = 0.2,
        max_tokens: int = 2048,
        timeout: float = 30.0,
    ) -> LLMResult:
        if not self.api_key:
            raise ProviderAuthError(self.name, "GROQ_API_KEY is not configured")

        chosen_model = model or self.default_model
        payload = {
            "model": chosen_model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

        effective_timeout = _safe_timeout(timeout)
        start_time = time.perf_counter()
        try:
            client = _get_shared_client()
            response = await client.post(
                self.BASE_URL, json=payload, headers=headers, timeout=effective_timeout
            )
        except httpx.TimeoutException as e:
            raise ProviderUnavailableError(
                self.name, f"Request timed out after {effective_timeout}s: {e}"
            ) from e
        except httpx.RequestError as e:
            raise ProviderUnavailableError(self.name, f"Connection error: {e}") from e

        latency_ms = (time.perf_counter() - start_time) * 1000.0

        if response.status_code == 429:
            raise ProviderRateLimitError(self.name, response.text)
        if response.status_code in (401, 403):
            raise ProviderAuthError(self.name, response.text)
        if response.status_code >= 500:
            raise ProviderUnavailableError(
                self.name, f"Server error {response.status_code}: {response.text}"
            )
        if response.status_code != 200:
            raise ProviderError(
                self.name, f"Unexpected response {response.status_code}: {response.text}"
            )

        data = response.json()
        choice = data["choices"][0]
        usage = data.get("usage", {})
        prompt_tokens = usage.get("prompt_tokens", 0)
        completion_tokens = usage.get("completion_tokens", 0)
        total_tokens = usage.get("total_tokens", prompt_tokens + completion_tokens)

        return LLMResult(
            content=choice["message"]["content"] or "",
            provider=self.name,
            model=data.get("model", chosen_model),
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
            latency_ms=latency_ms,
            finish_reason=choice.get("finish_reason", "stop"),
        )


class GeminiProvider(BaseProvider):
    """Google Gemini API provider using the OpenAI-compatible endpoint."""

    name: str = "gemini"
    BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"

    def __init__(self, api_key: str | None = None, default_model: str | None = None) -> None:
        settings = get_settings()
        self.api_key = api_key or settings.gemini_api_key
        self.default_model = default_model or settings.gemini_model

    async def call(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float = 0.2,
        max_tokens: int = 2048,
        timeout: float = 30.0,
    ) -> LLMResult:
        if not self.api_key:
            raise ProviderAuthError(self.name, "GEMINI_API_KEY is not configured")

        chosen_model = model or self.default_model
        payload = {
            "model": chosen_model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

        effective_timeout = _safe_timeout(timeout)
        start_time = time.perf_counter()
        try:
            client = _get_shared_client()
            response = await client.post(
                self.BASE_URL, json=payload, headers=headers, timeout=effective_timeout
            )
        except httpx.TimeoutException as e:
            raise ProviderUnavailableError(
                self.name, f"Request timed out after {effective_timeout}s: {e}"
            ) from e
        except httpx.RequestError as e:
            raise ProviderUnavailableError(self.name, f"Connection error: {e}") from e

        latency_ms = (time.perf_counter() - start_time) * 1000.0

        if response.status_code == 429:
            raise ProviderRateLimitError(self.name, response.text)
        if response.status_code in (401, 403):
            raise ProviderAuthError(self.name, response.text)
        if response.status_code >= 500:
            raise ProviderUnavailableError(
                self.name, f"Server error {response.status_code}: {response.text}"
            )
        if response.status_code != 200:
            raise ProviderError(
                self.name, f"Unexpected response {response.status_code}: {response.text}"
            )

        data = response.json()
        choice = data["choices"][0]
        usage = data.get("usage", {})
        prompt_tokens = usage.get("prompt_tokens", 0)
        completion_tokens = usage.get("completion_tokens", 0)
        total_tokens = usage.get("total_tokens", prompt_tokens + completion_tokens)

        return LLMResult(
            content=choice["message"]["content"] or "",
            provider=self.name,
            model=data.get("model", chosen_model),
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
            latency_ms=latency_ms,
            finish_reason=choice.get("finish_reason", "stop"),
        )


class OpenRouterProvider(BaseProvider):
    """OpenRouter API provider (rotating free models fallback)."""

    name: str = "openrouter"
    BASE_URL = "https://openrouter.ai/api/v1/chat/completions"

    def __init__(
        self, api_key: str | None = None, fallback_models: list[str] | None = None
    ) -> None:
        settings = get_settings()
        self.api_key = api_key or settings.openrouter_api_key
        if fallback_models:
            self.fallback_models = fallback_models
        else:
            self.fallback_models = [
                m.strip() for m in settings.openrouter_models.split(",") if m.strip()
            ]

    async def call(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float = 0.2,
        max_tokens: int = 2048,
        timeout: float = 30.0,
    ) -> LLMResult:
        if not self.api_key:
            raise ProviderAuthError(self.name, "OPENROUTER_API_KEY is not configured")

        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": _openrouter_referer(),
            "X-Title": "Assurely Insurance Transparency Platform",
        }

        # If a specific model is requested, try it. Otherwise try each fallback model in sequence.
        candidate_models = [model] if model else self.fallback_models
        last_exception: Exception | None = None
        effective_timeout = _safe_timeout(timeout)
        deadline = time.monotonic() + effective_timeout

        for cand in candidate_models:
            if not cand:
                continue
            remaining = deadline - time.monotonic()
            if remaining <= 0.1:
                last_exception = ProviderUnavailableError(
                    self.name, f"OpenRouter model loop exhausted {effective_timeout}s budget"
                )
                break
            payload = {
                "model": cand,
                "messages": messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
            }

            start_time = time.perf_counter()
            try:
                client = _get_shared_client()
                response = await client.post(
                    self.BASE_URL,
                    json=payload,
                    headers=headers,
                    timeout=min(effective_timeout, remaining),
                )
            except (httpx.TimeoutException, httpx.RequestError) as e:
                logger.warning("OpenRouter model %s connection failed: %s. Trying next...", cand, e)
                last_exception = ProviderUnavailableError(
                    self.name, f"Connection to {cand} failed: {e}"
                )
                continue

            latency_ms = (time.perf_counter() - start_time) * 1000.0

            if response.status_code == 429:
                logger.warning(
                    "OpenRouter model %s rate-limited (429). Trying next fallback model...", cand
                )
                last_exception = ProviderRateLimitError(self.name, response.text)
                continue

            if response.status_code in (401, 403):
                raise ProviderAuthError(self.name, response.text)

            if response.status_code >= 500:
                logger.warning(
                    "OpenRouter model %s 5xx error: %s. Trying next...", cand, response.status_code
                )
                last_exception = ProviderUnavailableError(
                    self.name, f"Model {cand} 5xx: {response.text}"
                )
                continue

            if response.status_code != 200:
                last_exception = ProviderError(
                    self.name, f"Model {cand} status {response.status_code}: {response.text}"
                )
                continue

            data = response.json()
            choice = data["choices"][0]
            usage = data.get("usage", {})
            prompt_tokens = usage.get("prompt_tokens", 0)
            completion_tokens = usage.get("completion_tokens", 0)
            total_tokens = usage.get("total_tokens", prompt_tokens + completion_tokens)

            return LLMResult(
                content=choice["message"]["content"] or "",
                provider=self.name,
                model=data.get("model", cand),
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
                total_tokens=total_tokens,
                latency_ms=latency_ms,
                finish_reason=choice.get("finish_reason", "stop"),
            )

        if last_exception:
            raise last_exception
        raise ProviderUnavailableError(self.name, "All candidate OpenRouter models failed")
