"""Binding-based retrieval over an explicitly published public clause corpus.

No Chroma import, local seed fallback, customer-document namespace or deterministic
policy-term lookup. A model change requires a new reviewed corpus/index namespace.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import math
from datetime import UTC, datetime
from typing import Any

from app.rag.vector_store import _matching_products

MODEL = "@cf/baai/bge-small-en-v1.5"
POOLING = "mean"


async def retrieve_workers_facts(
    env: Any, query: str, *, count: int = 3, scope_query: str | None = None,
) -> list[dict[str, Any]]:
    """Fail closed on missing bindings, stale indexes, scope or citation mismatch."""
    if not isinstance(query, str) or not 1 <= len(query) <= 4000 or not 1 <= count <= 10:
        return []
    try:
        async with asyncio.timeout(15):
            catalog = env.CLAUSE_CATALOG.get(env.CLAUSE_CATALOG.idFromName("public-health"))
            response = await catalog.fetch("https://private-catalog/manifest")
            if not response.ok:
                return []
            manifest = await response.json()
            if (manifest.get("model") != MODEL or manifest.get("pooling") != POOLING
                    or manifest.get("dimensions") != 384
                    or not isinstance(manifest.get("revision"), str)
                    or not isinstance(manifest.get("namespace"), str)
                    or not isinstance(manifest.get("products"), list)
                    or not all(isinstance(name, str) for name in manifest["products"])):
                return []
            named = _matching_products(scope_query if scope_query is not None else query,
                                       ({"product_name": name} for name in manifest["products"]))
            if len(named) > 20:
                return []
            embedding = await env.AI.run(MODEL, {"text": [query], "pooling": POOLING})
            vector = embedding["data"][0]
            if (len(vector) != 384 or not all(
                type(value) in {int, float} and math.isfinite(value) for value in vector
            )):
                return []
            options: dict[str, Any] = {"topK": count, "returnMetadata": "all",
                                       "namespace": manifest["namespace"]}
            if named:
                # Hash full names to avoid Vectorize's 64-byte string-index truncation.
                options["filter"] = {"product_key": {"$in": [
                    hashlib.sha256(name.encode()).hexdigest() for name in named
                ]}}
            result = await env.CLAUSES.query(vector, options)
            matches = result["matches"]
            if not isinstance(matches, list) or len(matches) > count:
                return []
            ids = [match["id"] for match in matches]
            if not all(isinstance(item, str) and len(item) == 64 for item in ids):
                return []
            response = await catalog.fetch("https://private-catalog/records", method="POST",
                                           body=json.dumps({"ids": ids}),
                                           headers={"Content-Type": "application/json"})
            if not response.ok:
                return []
            records = await response.json()
            if records["revision"] != manifest["revision"]:
                return []
            facts = []
            for match in matches:
                record = records["records"].get(match["id"])
                if not record or named and record["product_name"] not in named:
                    continue
                digest = hashlib.sha256(record["claim"].encode()).hexdigest()
                if (record["indexed_content_hash"] != digest
                        or match.get("metadata", {}).get("indexed_content_hash") != digest):
                    continue
                facts.append({key: record[key] for key in (
                    "claim", "source", "url", "last_verified", "version_hash",
                    "indexed_content_hash",
                )} | {"retrieved_at": datetime.now(UTC).isoformat()})
            return facts
    except Exception:
        # No query text, model output, private records or URLs are logged.
        return []
