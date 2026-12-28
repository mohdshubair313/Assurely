"""Vector store interface — wraps ChromaDB for document storage and retrieval.

Provides a clean abstraction over the vector DB so we can swap
Chroma for pgvector or Qdrant if we outgrow it (per HLD/LLD § 4).

Features:
  - Similarity search for policy clause wording and conditions.
  - Every chunk carries citation metadata: insurer, product_name, UIN,
    section/clause, last_verified, source_url.
  - Robust offline / in-memory fallback for local unit tests.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Any

from app.core.config import get_settings

logger = logging.getLogger(__name__)


def _matching_products(query: str, metadatas: Iterable[dict[str, Any] | None]) -> list[str]:
    """Resolve complete indexed product names with word boundaries, without an LLM."""
    normalized_query = " ".join(re.findall(r"\w+", query.casefold()))
    matches: set[tuple[int, int, str]] = set()
    for metadata in metadatas:
        name = metadata.get("product_name") if isinstance(metadata, dict) else None
        if not isinstance(name, str) or not name.strip():
            continue
        normalized_name = " ".join(re.findall(r"\w+", name.casefold()))
        if normalized_name:
            for match in re.finditer(
                rf"(?<!\w){re.escape(normalized_name)}(?!\w)", normalized_query
            ):
                matches.add((match.start(), match.end(), name))
    # A longer product name does not implicitly request its shorter-name sibling.
    return sorted(
        {
            name
            for start, end, name in matches
            if not any(
                other_start <= start and end <= other_end and other_end - other_start > end - start
                for other_start, other_end, _ in matches
            )
        }
    )


# Standard seeded clauses from verified insurer filings
DEFAULT_SEEDED_CLAUSES: list[dict[str, Any]] = [
    {
        "id": "hdfc-optima-secure-benefit",
        "insurer": "HDFC ERGO General Insurance",
        "product_name": "Optima Secure",
        "uin": "HDFHLIP21557V022021",
        "section": "Section 3.1 — 4X Coverage Benefit",
        "content": (
            "Under the Secure Benefit, the base sum insured doubles to 2X from day 1 "
            "for hospitalization. Plus Benefit adds 50% per claim-free year up to 100%, "
            "and Restore Benefit provides 100% instant recharge."
        ),
        "source": "HDFC ERGO Optima Secure Policy Wording Section 3.1 (UIN: HDFHLIP21557V022021)",
        "url": "https://www.hdfcergo.com/policy-wordings/optima-secure.pdf",
        "last_verified": "2024-01-01",
    },
    {
        "id": "hdfc-optima-waiting-period",
        "insurer": "HDFC ERGO General Insurance",
        "product_name": "Optima Secure",
        "uin": "HDFHLIP21557V022021",
        "section": "Section 4.2 — Waiting Periods",
        "content": (
            "Initial waiting period of 30 days applies for any illness except accident. "
            "Pre-existing disease (PED) waiting period is 36 months of continuous coverage. "
            "Specific named ailments carry a 24-month waiting period."
        ),
        "source": "HDFC ERGO Optima Secure Policy Wording Section 4.2 (UIN: HDFHLIP21557V022021)",
        "url": "https://www.hdfcergo.com/policy-wordings/optima-secure.pdf",
        "last_verified": "2024-01-01",
    },
    {
        "id": "hdfc-optima-room-rent",
        "insurer": "HDFC ERGO General Insurance",
        "product_name": "Optima Secure",
        "uin": "HDFHLIP21557V022021",
        "section": "Section 2.4 — Room Rent Limits",
        "content": (
            "No room rent capping or proportionate deduction applies across any sum insured tier. "
            "Covered up to Single Private A/C Room without co-payment."
        ),
        "source": "HDFC ERGO Optima Secure Policy Wording Section 2.4 (UIN: HDFHLIP21557V022021)",
        "url": "https://www.hdfcergo.com/policy-wordings/optima-secure.pdf",
        "last_verified": "2024-01-01",
    },
    {
        "id": "care-supreme-unlimited-recharge",
        "insurer": "Care Health Insurance",
        "product_name": "Care Supreme",
        "uin": "CHIHLIP22158V012122",
        "section": "Section 2.1 — Unlimited Automatic Recharge",
        "content": (
            "Provides unlimited automatic restoration of sum insured "
            "for same or different illnesses "
            "during the policy year upon exhaustion of base sum insured."
        ),
        "source": "Care Supreme Policy Wording Section 2.1 (UIN: CHIHLIP22158V012122)",
        "url": "https://www.careinsurance.com/policy-wordings/care-supreme.pdf",
        "last_verified": "2024-01-01",
    },
    {
        "id": "care-supreme-cumulative-bonus",
        "insurer": "Care Health Insurance",
        "product_name": "Care Supreme",
        "uin": "CHIHLIP22158V012122",
        "section": "Section 3.3 — Cumulative Bonus Booster",
        "content": (
            "50% increase in base sum insured for every claim-free year up to a maximum of 100% "
            "without reduction on claims."
        ),
        "source": "Care Supreme Policy Wording Section 3.3 (UIN: CHIHLIP22158V012122)",
        "url": "https://www.careinsurance.com/policy-wordings/care-supreme.pdf",
        "last_verified": "2024-01-01",
    },
    {
        "id": "star-comprehensive-hospitalization",
        "insurer": "Star Health and Allied Insurance",
        "product_name": "Star Comprehensive",
        "uin": "SHAHLIP21254V052021",
        "section": "Section B.1 — Inpatient & Day Care Cover",
        "content": (
            "Covers in-patient hospitalization expenses, pre-hospitalization (60 days), "
            "post-hospitalization (90 days), daycare procedures, and maternity delivery expenses "
            "subject to a 24-month waiting period."
        ),
        "source": "Star Health Comprehensive Policy Wording Section B.1 (UIN: SHAHLIP21254V052021)",
        "url": "https://www.starhealth.in/policy-wordings/comprehensive.pdf",
        "last_verified": "2024-01-01",
    },
]


class PolicyVectorStore:
    """Interface to ChromaDB vector store with in-memory fallback."""

    def __init__(self) -> None:
        self.settings = get_settings()
        self._client: Any = None
        self._collection: Any = None
        self._fallback_docs: list[dict[str, Any]] = list(DEFAULT_SEEDED_CLAUSES)
        if getattr(self.settings, "deployment_mode", "public") == "internal_testing":
            # Internal infrastructure tests never treat bundled examples as reviewed evidence.
            self._fallback_docs = []
            return
        self._init_chroma()

    def _init_chroma(self) -> None:
        """Attempt to connect to ChromaDB container."""
        try:
            import chromadb
            import chromadb.errors as chroma_errors

            self._client = chromadb.HttpClient(
                host=self.settings.chroma_host,
                port=self.settings.chroma_port,
            )
            # Open an existing collection without resubmitting creation metadata.
            # The deployed 0.6 service rejects that get-or-create request with
            # KeyError('_type'), even though ordinary collection reads work.
            missing_collection_errors = tuple(
                getattr(chroma_errors, name)
                for name in ("InvalidCollectionException", "NotFoundError")
                if hasattr(chroma_errors, name)
            )
            try:
                self._collection = self._client.get_collection(name="policy_clauses")
            except missing_collection_errors:
                self._collection = self._client.create_collection(
                    name="policy_clauses",
                    metadata={"hnsw:space": "cosine"},
                )
            # Seed default clauses if empty
            if self._collection.count() == 0:
                self._seed_default_clauses()
            logger.info(
                "Connected to ChromaDB at %s:%s",
                self.settings.chroma_host,
                self.settings.chroma_port,
            )
        except Exception as e:
            logger.warning("ChromaDB unavailable (%s); using in-memory clause store", e)
            self._client = None
            self._collection = None

    def _seed_default_clauses(self) -> None:
        """Seed the ChromaDB collection with initial policy clauses after screening."""
        if not self._collection:
            return
        from app.rag.ingestion_screening import screen_document

        ids = [doc["id"] for doc in DEFAULT_SEEDED_CLAUSES]
        documents = [doc["content"] for doc in DEFAULT_SEEDED_CLAUSES]
        metadatas = [
            {
                "insurer": doc["insurer"],
                "product_name": doc["product_name"],
                "uin": doc["uin"],
                "section": doc["section"],
                "source": doc["source"],
                "url": doc["url"],
                "last_verified": doc["last_verified"],
            }
            for doc in DEFAULT_SEEDED_CLAUSES
        ]
        screening_results = [
            screen_document(content=doc["content"], source_url=doc["url"])
            for doc in DEFAULT_SEEDED_CLAUSES
        ]
        self.add(
            documents=documents,
            metadatas=metadatas,
            ids=ids,
            screening_results=screening_results,
        )

    def add(
        self,
        documents: list[str],
        metadatas: list[dict[str, Any]],
        ids: list[str],
        screening_results: list[Any],
        source_contents: list[str | bytes] | None = None,
    ) -> None:
        """Add screened documents to the vector store.

        ENFORCEMENT (AGENTS.md rule 3, single gate requirement):
        Every document must be accompanied by an ADMIT ScreeningResult.
        Any missing screening result, quarantined result, or hash mismatch
        fails closed immediately with PermissionError or ValueError.
        """
        if not documents:
            return

        if len(documents) != len(screening_results):
            raise ValueError(
                f"Mismatch: received {len(documents)} documents but "
                f"{len(screening_results)} screening results."
            )
        if len(documents) != len(ids) or len(documents) != len(metadatas):
            raise ValueError("documents, metadatas, and ids must have the same length.")
        if source_contents is not None and len(documents) != len(source_contents):
            raise ValueError("documents and source_contents must have the same length.")

        from app.rag.ingestion_screening import ScreeningOutcome, compute_sha256

        # Validate each document against its screening result
        for index, (doc, meta, doc_id, screen) in enumerate(
            zip(documents, metadatas, ids, screening_results, strict=True)
        ):
            if screen is None:
                raise PermissionError(
                    f"Unscreened document rejected: document '{doc_id}' lacks a screening result."
                )
            if getattr(screen, "outcome", None) != ScreeningOutcome.ADMIT:
                reasons = getattr(screen, "reasons", ["Document not admitted"])
                raise PermissionError(
                    f"Quarantined document rejected: document '{doc_id}' failed screening "
                    f"with reasons: {reasons}"
                )
            actual_hash = compute_sha256(doc)
            indexed_hash = getattr(screen, "indexed_content_hash", None)
            expected_indexed_hash = indexed_hash or getattr(screen, "version_hash", None)
            if expected_indexed_hash != actual_hash:
                raise ValueError(
                    f"Integrity check failed: document '{doc_id}' hash mismatch "
                    f"(expected {expected_indexed_hash}, got {actual_hash})."
                )
            source_content = source_contents[index] if source_contents is not None else doc
            if getattr(screen, "version_hash", None) != compute_sha256(source_content):
                raise ValueError(
                    f"Integrity check failed: source document '{doc_id}' hash mismatch."
                )

            # Ensure metadata carries provenance per rule 6
            meta["version_hash"] = screen.version_hash
            meta["indexed_content_hash"] = actual_hash
            meta["retrieved_at"] = screen.timestamp
            if "url" not in meta or not meta["url"]:
                meta["url"] = screen.source_url

        # Store in Chroma if available
        if self._collection is not None:
            self._collection.add(ids=ids, documents=documents, metadatas=metadatas)

        # Store in fallback docs for local in-memory search
        for doc, meta, doc_id in zip(documents, metadatas, ids, strict=True):
            # Avoid duplicate ids in fallback docs
            self._fallback_docs = [d for d in self._fallback_docs if d.get("id") != doc_id]
            self._fallback_docs.append(
                {
                    "id": doc_id,
                    "content": doc,
                    "insurer": meta.get("insurer", ""),
                    "product_name": meta.get("product_name", ""),
                    "uin": meta.get("uin", ""),
                    "section": meta.get("section", ""),
                    "source": meta.get("source", ""),
                    "url": meta.get("url", ""),
                    "last_verified": meta.get("last_verified", ""),
                    "version_hash": meta.get("version_hash", ""),
                    "indexed_content_hash": meta.get("indexed_content_hash", ""),
                    "retrieved_at": meta.get("retrieved_at", ""),
                }
            )

    def similarity_search(
        self, query: str, top_k: int = 3, *, scope_query: str | None = None
    ) -> list[dict[str, Any]]:
        """Search policy clauses relevant to the user's query or profile."""
        results: list[dict[str, Any]] = []
        scope_text = scope_query if scope_query is not None else query
        named_products = _matching_products(scope_text, self._fallback_docs)

        if self._collection is not None:
            try:
                catalog = self._collection.get(include=["metadatas"])
                named_products = sorted(
                    set(named_products)
                    | set(_matching_products(scope_text, catalog.get("metadatas") or []))
                )
            except Exception:
                # A failed scope lookup must not silently search every insurer.
                logger.warning("Policy scope metadata lookup failed", exc_info=True)
                return []
            try:
                query_options: dict[str, Any] = {}
                if named_products:
                    query_options["where"] = {"product_name": {"$in": named_products}}
                count = self._collection.count()
                if count == 0:
                    return []
                query_res = self._collection.query(
                    query_texts=[query],
                    n_results=min(top_k, count),
                    **query_options,
                )
                docs = query_res.get("documents", [[]])[0]
                metas = query_res.get("metadatas", [[]])[0]
                for doc, meta in zip(docs, metas, strict=True):
                    if named_products and meta.get("product_name") not in named_products:
                        continue
                    results.append(
                        {
                            "claim": doc,
                            "source": meta.get("source", ""),
                            "url": meta.get("url", ""),
                            "last_verified": meta.get("last_verified", ""),
                            "retrieved_at": datetime.now(UTC).isoformat(),
                            "version_hash": meta.get("version_hash", ""),
                            "indexed_content_hash": meta.get("indexed_content_hash", ""),
                        }
                    )
                if results or named_products:
                    return results
            except Exception as e:
                logger.warning(
                    "Chroma similarity query failed: %s; falling back to memory store", e
                )

        # In-memory keyword match fallback — retain critical short domain acronyms
        # and exclude zero-score documents so unrelated clauses are not returned.
        short_domain_terms = frozenset(
            {"ped", "icu", "age", "pay", "cis", "uin", "ncb", "tpa", "si", "opd"}
        )
        q_tokens = list(
            dict.fromkeys(
                tok
                for tok in re.findall(r"[a-z0-9]+", query.casefold())
                if len(tok) > 3 or tok in short_domain_terms
            )
        )
        scored_docs: list[tuple[int, dict[str, Any]]] = []
        for doc in self._fallback_docs:
            if named_products and doc.get("product_name") not in named_products:
                continue
            haystack = (
                f"{doc['content']} {doc['section']} {doc.get('product_name', '')}".casefold()
            )
            doc_tokens = set(re.findall(r"[a-z0-9]+", haystack))
            score = sum(
                1
                for token in q_tokens
                if token in doc_tokens or (len(token) > 3 and token in haystack)
            )
            if score > 0:
                scored_docs.append((score, doc))

        scored_docs.sort(key=lambda x: x[0], reverse=True)
        selected = [doc for _, doc in scored_docs[:top_k]]

        for item in selected:
            results.append(
                {
                    "claim": item["content"],
                    "source": item["source"],
                    "url": item["url"],
                    "last_verified": item["last_verified"],
                    "retrieved_at": datetime.now(UTC).isoformat(),
                    "version_hash": item.get("version_hash", ""),
                    "indexed_content_hash": item.get("indexed_content_hash", ""),
                }
            )
        return results


# Global singleton vector store instance
_vector_store_instance: PolicyVectorStore | None = None


def get_vector_store() -> PolicyVectorStore:
    """Return or initialize the singleton vector store instance."""
    global _vector_store_instance
    if _vector_store_instance is None:
        _vector_store_instance = PolicyVectorStore()
    return _vector_store_instance
