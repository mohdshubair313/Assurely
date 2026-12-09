"""Read-only Aiven TLS/transaction probe; never print connection configuration.

This host-side check is not proof of Cloudflare runtime or aggregate pool limits.
It never migrates data or changes the application's selected connection URL.
"""
from __future__ import annotations

import argparse
import asyncio
import json
from pathlib import Path

from dotenv import dotenv_values
from sqlalchemy import text

from app.db.workers_session import WorkersSessionFactory, workers_engine


def private_config(path: Path) -> tuple[str, str]:
    values = dotenv_values(path)
    primary, alias = values.get("DATABASE_URL"), values.get("DB_URL")
    if primary and alias and primary != alias:
        raise ValueError("conflicting_database_keys")
    uri = primary or alias
    if not uri:
        raise ValueError("database_url_missing")
    ca_pem = values.get("DATABASE_CA_PEM") or ""
    ca_file = values.get("DATABASE_CA_FILE")
    if ca_file:
        location = Path(ca_file)
        if not location.is_absolute():
            location = path.parent / location
        file_pem = location.read_text(encoding="utf-8")
        if ca_pem and ca_pem.strip() != file_pem.strip():
            raise ValueError("conflicting_database_ca_settings")
        ca_pem = file_pem
    return uri, ca_pem


async def verify(uri: str, ca_pem: str) -> dict[str, bool]:
    engine = workers_engine(uri, ca_pem=ca_pem)
    try:
        sessions = WorkersSessionFactory(engine)
        async with sessions() as db, db.begin():
            await db.execute(text("SET LOCAL statement_timeout = '5s'"))
            await db.execute(text("SET LOCAL lock_timeout = '1s'"))
            one = await db.scalar(text("SELECT 1"))
            # A dedicated synthetic key, transaction-scoped, never an application lock.
            acquired = await db.scalar(text(
                "SELECT pg_try_advisory_xact_lock(hashtextextended(:key, 0))"
            ), {"key": "assurely:workers:synthetic-acceptance:20261206"})
            secure = await db.scalar(text(
                "SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()"
            ))
            await db.rollback()
        return {"connected": one == 1, "verified_tls": bool(secure),
                "transaction_advisory_lock": acquired is True, "rolled_back": True}
    finally:
        engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--env-file", type=Path, default=Path(".env"))
    parser.add_argument("--ca-file", type=Path,
                        help="Private Aiven CA PEM, independently obtained from its console")
    args = parser.parse_args()
    try:
        url, ca = private_config(args.env_file)
        if args.ca_file:
            supplied = args.ca_file.read_text(encoding="utf-8")
            if ca and supplied.strip() != ca.strip():
                raise ValueError("conflicting_database_ca_settings")
            ca = supplied
        result = asyncio.run(verify(url, ca))
    except Exception as exc:
        # Driver errors may contain connection details. Emit a type only.
        print(json.dumps({"accepted": False, "error_type": type(exc).__name__}))
        raise SystemExit(1) from None
    print(json.dumps(result))
    raise SystemExit(0 if all(result.values()) else 1)
