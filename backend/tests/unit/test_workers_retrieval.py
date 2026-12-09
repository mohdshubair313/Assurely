import hashlib
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest

from app.rag.workers_retriever import MODEL, retrieve_workers_facts


def fixture():
    claim = "SYNTHETIC reviewed public clause wording with a preserved page source."
    record = {"id": "1" * 64, "claim": claim, "source": "Synthetic policy page 2",
              "url": "https://example.com/synthetic-policy", "last_verified": "2026-12-01",
              "version_hash": "2" * 64, "indexed_content_hash": hashlib.sha256(
                  claim.encode()).hexdigest(), "product_name": "Synthetic Health Plan"}
    manifest = {"revision": "3" * 64, "namespace": "health-synthetic", "model": MODEL,
                "dimensions": 384, "pooling": "mean", "products": [record["product_name"]]}
    records = {"revision": manifest["revision"], "records": {record["id"]: record}}
    responses = [SimpleNamespace(ok=True, json=AsyncMock(return_value=value))
                 for value in (manifest, records)]
    catalog = SimpleNamespace(fetch=AsyncMock(side_effect=responses))
    match = {"id": record["id"], "metadata": {
        "indexed_content_hash": record["indexed_content_hash"]}}
    env = SimpleNamespace(
        CLAUSE_CATALOG=SimpleNamespace(get=Mock(return_value=catalog),
                                       idFromName=Mock(return_value="public-health")),
        AI=SimpleNamespace(run=AsyncMock(return_value={"data": [[0.1] * 384]})),
        CLAUSES=SimpleNamespace(query=AsyncMock(return_value={"matches": [match]})),
    )
    return env, record, records, manifest, match


@pytest.mark.asyncio
async def test_retrieval_preserves_canonical_citations_and_product_filter():
    env, record, _, manifest, _ = fixture()
    facts = await retrieve_workers_facts(env, "Explain Synthetic Health Plan clauses")
    assert len(facts) == 1
    for field in ("claim", "source", "url", "last_verified", "version_hash",
                  "indexed_content_hash"):
        assert facts[0][field] == record[field]
    options = env.CLAUSES.query.call_args.args[1]
    assert options["namespace"] == manifest["namespace"]
    assert options["filter"] == {"product_key": {"$in": [hashlib.sha256(
        record["product_name"].encode()).hexdigest()]}}
    assert env.AI.run.call_args.args == (MODEL, {
        "text": ["Explain Synthetic Health Plan clauses"], "pooling": "mean"})


@pytest.mark.asyncio
@pytest.mark.parametrize("problem", ["wrong_product", "stale_index", "changed_revision",
                                   "altered_clause", "wrong_model", "invalid_vector"])
async def test_retrieval_mismatch_fails_closed_without_seed_fallback(problem):
    env, record, records, manifest, match = fixture()
    if problem == "wrong_product":
        record["product_name"] = "Another Plan"
    elif problem == "stale_index":
        match["metadata"]["indexed_content_hash"] = "4" * 64
    elif problem == "changed_revision":
        records["revision"] = "4" * 64
    elif problem == "altered_clause":
        record["claim"] += " changed after review"
    elif problem == "wrong_model":
        manifest["model"] = "unreviewed-model"
    else:
        env.AI.run.return_value = {"data": [[float("nan")] * 384]}
    assert await retrieve_workers_facts(env, "Explain Synthetic Health Plan clauses") == []


@pytest.mark.asyncio
async def test_missing_bindings_and_catalog_outage_do_not_expand_scope():
    assert await retrieve_workers_facts(SimpleNamespace(), "synthetic") == []
    env, *_ = fixture()
    env.CLAUSE_CATALOG.get.return_value.fetch.side_effect = OSError("synthetic outage")
    assert await retrieve_workers_facts(env, "Synthetic Health Plan") == []
    env.AI.run.assert_not_called()
