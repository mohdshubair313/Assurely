"""Normalize standard hosting URLs for the asynchronous PostgreSQL driver."""

from urllib.parse import parse_qsl, urlencode


def async_database_url(url: str) -> str:
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            url = "postgresql+asyncpg://" + url[len(prefix):]
            break
    if not url.startswith("postgresql+asyncpg://") or "?" not in url:
        return url
    base, query = url.split("?", 1)
    pairs = parse_qsl(query, keep_blank_values=True)
    modes = [value for key, value in pairs if key == "sslmode"]
    if modes:
        if len(modes) != 1 or any(key == "ssl" for key, _ in pairs):
            raise ValueError("Conflicting PostgreSQL TLS settings")
        if modes[0] not in {"disable", "allow", "prefer", "require", "verify-ca", "verify-full"}:
            raise ValueError("Unsupported PostgreSQL TLS mode")
        pairs = [("ssl" if key == "sslmode" else key, value) for key, value in pairs]
        return base + "?" + urlencode(pairs)
    return url
