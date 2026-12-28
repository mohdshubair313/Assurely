"""FastAPI application factory.

Mounts all API routers (v1) and configures middleware.
Entrypoint for uvicorn: ``uvicorn app.main:app``.

Responsibilities:
  - Create the FastAPI instance with metadata (title, version, docs URL).
  - Include the v1 API router.
  - Expose health check endpoint GET /health.
  - Register startup/shutdown lifecycle hooks for Postgres, Redis, and Chroma.
  - Attach CORS and logging middleware.
"""

from __future__ import annotations

import asyncio
import hmac
import logging
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import AsyncExitStack, asynccontextmanager, suppress

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from starlette.responses import JSONResponse, Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.v1.router import api_v1_router
from app.cache.redis_client import close_redis_client
from app.core.config import get_settings
from app.core.correlation import correlation_scope
from app.core.exception_log import LoggingBoundary
from app.core.tracing import flush_langfuse

logger = logging.getLogger(__name__)


class RequestErrorBoundary:
    """Correlate all HTTP failures without logging URLs, headers or bodies."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def tracked_send(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        with correlation_scope():
            try:
                await self.app(scope, receive, tracked_send)
            except Exception:
                logger.exception("Unhandled API failure")
                if not started:
                    response = JSONResponse(
                        {"detail": "Unable to process this request."}, status_code=500
                    )
                    await response(scope, receive, send)
                else:
                    raise


class GatewayBoundary:
    """Require the trusted frontend/operator ingress secret outside development."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        # Exactly this provider path uses mandatory raw-body HMAC instead of the browser secret.
        settings = get_settings()
        if (getattr(settings, "deployment_mode", "public") == "internal_testing"
                and scope["type"] in {"http", "websocket"}
                and any(part in scope["path"].split("/") for part in (
                    "policy-reviews", "policy-publications", "customer-policy-reviews",
                    "advisor-reviews", "human-review", "human-review-queue", "report-release",
                ))):
            if scope["type"] == "websocket":
                await send({"type": "websocket.close", "code": 1008})
            else:
                await JSONResponse({"detail": "Unavailable during internal testing."},
                                   status_code=403)(scope, receive, send)
            return
        if scope["type"] == "http" and scope["path"] not in {
            "/health", "/ready", "/v1/webhooks/vaani", "/v1/webhooks/razorpay-test"
        }:
            settings = get_settings()
            if settings.environment != "development":
                expected = settings.backend_gateway_token.get_secret_value().encode()
                supplied = [value for key, value in scope["headers"]
                            if key.lower() == b"x-assurely-gateway-key"]
                if len(expected) < 32 or len(supplied) != 1 or not hmac.compare_digest(
                    supplied[0], expected,
                ):
                    response = JSONResponse(
                        {"detail": "Service access is unavailable."}, status_code=403,
                    )
                    await response(scope, receive, send)
                    return
        await self.app(scope, receive, send)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Application startup and shutdown lifecycle hooks."""
    settings = get_settings()
    boundary = LoggingBoundary(settings, require_posix=(settings.environment != "development"))
    app.state.exception_sink = boundary.sink

    async def retention_loop() -> None:
        while True:
            await asyncio.sleep(settings.exception_log_cleanup_seconds)
            try:
                await asyncio.to_thread(boundary.sink.prune)
            except Exception:
                boundary.sink.failed = True
                logger.exception("Exception retention failed")

    cleanup = asyncio.create_task(retention_loop())
    from app.db.session import AsyncSessionLocal
    from app.voice.recovery import recovery_loop

    app.state.voice_recovery_ready = False
    voice_cleanup = asyncio.create_task(recovery_loop(
        AsyncSessionLocal, settings,
        lambda ready: setattr(app.state, "voice_recovery_ready", ready),
    )) if getattr(settings, "voice_recovery_mode", "daemon") == "daemon" else None
    app.state.voice_recovery_task = voice_cleanup
    try:
        from app.rag.vector_store import get_vector_store

        await asyncio.to_thread(get_vector_store)
    except Exception as e:
        logger.warning("Could not initialize vector store on startup: %s", e)

    try:
        async with AsyncExitStack() as stack:
            if settings.environment != "development":
                from app.api.v1 import message
                from app.graph.runtime import durable_graph

                message.set_production_graph(await stack.enter_async_context(durable_graph()))
                stack.callback(message.set_production_graph, None)
            logger.info("Application started")
            yield
    finally:
        if voice_cleanup is not None:
            voice_cleanup.cancel()
            with suppress(asyncio.CancelledError):
                await voice_cleanup
        cleanup.cancel()
        with suppress(asyncio.CancelledError):
            await cleanup
        try:
            await close_redis_client()
            await asyncio.to_thread(flush_langfuse)
        finally:
            boundary.close()


def create_app() -> FastAPI:
    """Instantiate and configure the FastAPI application."""
    settings = get_settings()

    app = FastAPI(
        title="InsuranceAI Advisory Platform API",
        description="Health insurance transparency and reviewed advisory platform for India.",
        version="0.1.0",
        docs_url="/docs" if settings.environment == "development" else None,
        redoc_url="/redoc" if settings.environment == "development" else None,
        openapi_url="/openapi.json" if settings.environment == "development" else None,
        lifespan=lifespan,
    )

    # CORS configuration
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(GatewayBoundary)
    app.add_middleware(RequestErrorBoundary)
    from app.ops.tunnel_boundary import TunnelBoundary

    app.add_middleware(TunnelBoundary)

    # Mount v1 router
    app.include_router(api_v1_router)
    from app.api.internal_recovery import router as recovery_router

    app.include_router(recovery_router)

    @app.middleware("http")
    async def notify_recovery(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        response = await call_next(request)
        if (getattr(settings, "voice_recovery_mode", "daemon") == "scheduled"
                and request.method != "GET"
                and response.status_code < 400
                and request.url.path.startswith(("/v1/voice", "/v1/consent",
                                                 "/v1/webhooks/vaani"))):
            from app.voice.scheduler_client import scheduler_request

            if not await scheduler_request(settings, "/wake"):
                logger.warning("Recovery scheduling hint failed; reconciliation required")
        return response

    @app.get("/health", tags=["health"])
    async def health_check() -> dict[str, str]:
        """Process and restricted-diagnostics liveness probe."""
        sink = getattr(app.state, "exception_sink", None)
        if sink is not None and sink.failed:
            from fastapi import HTTPException

            raise HTTPException(status_code=503, detail="Restricted diagnostics unavailable.")
        return {
            "status": "healthy",
            "environment": settings.environment,
            "version": "0.1.0",
        }

    @app.get("/ready", tags=["health"])
    async def readiness_check() -> JSONResponse:
        """Infrastructure readiness only; never a policy or delivery approval."""
        from app.api.v1 import message
        from app.ops.readiness import dependencies_ready

        sink = getattr(app.state, "exception_sink", None)
        runtime_ready = (settings.environment == "development"
                         or message.has_production_graph())
        voice_task = getattr(app.state, "voice_recovery_task", None)
        voice_ready = bool(getattr(app.state, "voice_recovery_ready", False)
                           and voice_task is not None and not voice_task.done())
        if getattr(settings, "voice_recovery_mode", "daemon") == "scheduled":
            from app.voice.scheduler_client import scheduler_request

            voice_ready = await scheduler_request(settings, "/health")
        ready = bool(sink is not None and not sink.failed and runtime_ready and voice_ready)
        if ready:
            ready = await dependencies_ready()
        return JSONResponse({"status": "ready" if ready else "unavailable"},
                            status_code=200 if ready else 503,
                            headers={"Cache-Control": "no-store"})

    return app


app = create_app()
