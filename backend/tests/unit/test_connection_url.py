import pytest

from app.db.connection_url import async_database_url


@pytest.mark.parametrize(("original", "expected"), [
    ("postgres://user:p%40ss@db/example", "postgresql+asyncpg://user:p%40ss@db/example"),
    ("postgresql://db/example", "postgresql+asyncpg://db/example"),
    ("postgresql+asyncpg://db/example", "postgresql+asyncpg://db/example"),
    ("postgres://db/example?sslmode=require", "postgresql+asyncpg://db/example?ssl=require"),
    ("postgresql+asyncpg://db/example?sslmode=verify-full",
     "postgresql+asyncpg://db/example?ssl=verify-full"),
    ("sqlite+aiosqlite:///example.db", "sqlite+aiosqlite:///example.db"),
])
def test_async_database_url(original: str, expected: str) -> None:
    assert async_database_url(original) == expected


@pytest.mark.parametrize("query", [
    "sslmode=require&ssl=disable", "sslmode=invalid", "sslmode=require&sslmode=disable",
])
def test_ambiguous_tls_settings_fail_closed(query: str) -> None:
    with pytest.raises(ValueError, match="TLS"):
        async_database_url("postgres://db/example?" + query)
