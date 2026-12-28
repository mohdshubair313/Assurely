"""health_domain_agent — Health Insurance Domain Agent.

Trigger: intent == "health" (or "both" in future phases).
Reads:   user_profile, messages.
Writes:  retrieved_facts (partial — health insurance portion).
Calls:   RAG retriever.

Covers individual health, family floater, and critical illness policies.
Runs in parallel with risk_analysis as part of Stage 2 fan-out.

Uses need-fit framing only — never ranking language (AGENTS.md rule 1).
Every retrieved fact must carry source + last-verified date (rule 6).
"""

from __future__ import annotations

import logging
import re
from typing import Any

from app.graph.state import SessionState
from app.rag.retriever import retrieve_health_facts

logger = logging.getLogger(__name__)

_CLAUSE_TOPIC = re.compile(
    r"\b(?:waiting[\s-]+periods?|exclusions?|excluded|co[\s-]?pay(?:ment)?s?|"
    r"deductibles?|room[\s-]+(?:rent|limits?|caps?)|sub[\s-]?limits?|"
    r"restoration|recharge|renewal|cashless|day[\s-]?care|maternity|portability|"
    r"consumables?|non[\s-]?payable|network|pre[\s-]?hospital(?:ization|isation)?|"
    r"post[\s-]?hospital(?:ization|isation)?|cumulative[\s-]+bonus|cataract|icu)\b",
    re.IGNORECASE,
)
_POLICY_STATUS = re.compile(
    r"\b(?:still\s+active|active|expired?|expiry|validity|valid|inactive|"
    r"discontinued|withdrawn|status)\b",
    re.IGNORECASE,
)
_REQUEST = re.compile(
    r"\?|\b(?:what|how|which|why|when|where|explain|compare|tell me|show me)\b",
    re.IGNORECASE,
)


def _latest_user_request(messages: list[dict[str, Any]]) -> str | None:
    """Keep the latest explicit request across short intake-only follow-ups.

    A newer explicit request supersedes an older waiting-period question. Preserve
    the actual wording and policy names rather than injecting an assumed duration.
    """
    latest_user_text = None
    for message in reversed(messages):
        content = message.get("content")
        if message.get("role") != "user" or not isinstance(content, str):
            continue
        if latest_user_text is None:
            latest_user_text = content.strip()
        if _CLAUSE_TOPIC.search(content) or _REQUEST.search(content):
            return content.strip()
    return latest_user_text


def _prior_named_scope(messages: list[dict[str, Any]], current_request: str) -> str | None:
    """Carry forward an earlier user turn's product context if a follow-up omits it.

    Only returns prior text when at least one earlier user message differs from
    the active request and mentions a plausible policy/insurer identifier (two
    adjacent capitalized words) that is not already in the active request.
    """
    product_hint = re.compile(r"\b[A-Z][a-zA-Z0-9]+(?:\s+[A-Z][a-zA-Z0-9]+)+\b")
    if product_hint.search(current_request):
        return None
    for message in reversed(messages):
        content = message.get("content")
        if message.get("role") != "user" or not isinstance(content, str):
            continue
        stripped = content.strip()
        if stripped == current_request:
            continue
        if product_hint.search(stripped):
            return f"{stripped}\n{current_request}"
    return None


def _fact_dedup_key(fact: dict[str, Any]) -> str:
    """Deduplicate by chunk identity/content hash rather than document source."""
    for key in ("id", "indexed_content_hash"):
        value = fact.get(key)
        if isinstance(value, str) and value.strip():
            return f"{key}:{value.strip()}"
    return f"content:{fact.get('source', '')}|{fact.get('claim', '')}"


async def health_domain_agent_node(state: SessionState) -> dict[str, Any]:
    """Execute the health_domain_agent node in Stage 2 parallel fan-out.

    Queries the vector store for an explicit clause-topic request, or for
    profile-based general cover needs when no such request is active,
    and populates state['retrieved_facts'].
    """
    user_profile = state.get("user_profile", {})
    session_id = state.get("session_id", "default_session")
    messages = state.get("messages", [])
    scope_query = _latest_user_request(messages)

    # Validity dates and archived status come from deterministic policy_terms
    # lookups. RAG has no authoritative policy-status role, so a pure status
    # request must not collect unrelated clause snippets — while a coverage/clause
    # question that happens to mention "active" (e.g. "Does my active policy
    # cover cataract?") still runs clause retrieval.
    is_clause_request = bool(scope_query and _CLAUSE_TOPIC.search(scope_query))
    if scope_query and _POLICY_STATUS.search(scope_query) and not is_clause_request:
        logger.info(
            "Health domain status request for session %s: clause retrieval skipped",
            session_id,
        )
        return {"retrieved_facts": []}

    # A requested clause topic is relevant regardless of the user's own PED status.
    request = scope_query if is_clause_request else None
    effective_scope: str | None = scope_query
    if request:
        queries = [request]
        effective_scope = _prior_named_scope(messages, request) or request
    else:
        queries = ["hospitalization room rent single private room restoration recharge"]
        if user_profile.get("pre_existing_conditions"):
            queries.append("pre-existing disease waiting period specific illnesses")
        if user_profile.get("dependents", 0) > 0:
            queries.append("family floater cumulative bonus maternity pre and post hospitalization")

    # Retrieve verified facts from vector store / seed corpus
    # Facts belong to this turn's request, not a previously requested insurer.
    retrieved_facts: list[dict[str, Any]] = []
    seen_keys: set[str] = set()

    for q in queries:
        from app.core.workers_context import workers_bindings

        env = workers_bindings()
        if env is not None:
            from app.rag.workers_retriever import retrieve_workers_facts

            facts = await retrieve_workers_facts(
                env, q, count=2, scope_query=effective_scope,
            )
        elif effective_scope is None:
            facts = retrieve_health_facts(query=q, top_k=2)
        else:
            facts = retrieve_health_facts(query=q, top_k=2, scope_query=effective_scope)
        for f in facts:
            dedup_key = _fact_dedup_key(f)
            if dedup_key not in seen_keys:
                seen_keys.add(dedup_key)
                retrieved_facts.append(f)

    logger.info(
        "Health domain agent completed for session %s: %d facts retrieved",
        session_id,
        len(retrieved_facts),
    )

    return {"retrieved_facts": retrieved_facts}
