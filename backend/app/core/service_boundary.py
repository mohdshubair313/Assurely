"""Shared server-to-server authentication and HTTPS origin validation."""

import hmac
from urllib.parse import urlsplit

from fastapi import HTTPException, Request


def authenticate(request: Request, expected: str) -> None:
    values = request.headers.getlist("authorization")
    if (len(expected) < 32 or len(values) != 1
            or not hmac.compare_digest(values[0].encode(), ("Bearer " + expected).encode())):
        raise HTTPException(403, "Service access is unavailable.")


def private_origin(value: str) -> str:
    url = urlsplit(value)
    if (url.scheme != "https" or not url.hostname or url.username or url.password
            or url.query or url.fragment or url.path not in ("", "/")):
        raise ValueError("A dedicated HTTPS origin is required")
    return value.rstrip("/")
