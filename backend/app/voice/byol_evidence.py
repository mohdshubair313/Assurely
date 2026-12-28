"""Buffered, freshly-authorized BYOL conversational bridge behind an independent staging gate.

Lock order: entitlement, session, call/managed operation, identity/consent,
response receipt, release request, report/advisor/publication controls. Provider
I/O is NEVER performed under these locks. A committed send_unknown intent is
never retried; socket delivery/actual provider audio remain external evidence.
"""

from __future__ import annotations

import asyncio
import hashlib
import re
import unicodedata
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from fastapi import HTTPException
from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.consent import CONSENT_VERSION, VOICE_REPORT_SPEECH_CONSENT_VERSION
from app.graph.nodes.guardrail import check_ranking_language, check_unlicensed_advice
from app.models.db.advisor_review import AdvisorDecision
from app.models.db.auth_identity import AuthIdentity
from app.models.db.consent_record import ConsentRecord
from app.models.db.voice import VoiceSession
from app.models.db.voice_byol_turn import VoiceByolTurn
from app.models.db.voice_case_binding import VoiceCaseBinding
from app.models.db.voice_lifecycle import VoiceManagedOperation
from app.models.db.voice_provider import VoiceProviderCall
from app.voice.byol import SAFE_RESPONSE, BindingDeniedError, ByolTurn, eligible
from app.voice.case_binding import VoiceCaseBindingService, reviewed_caption_packet
from app.voice.dialogue import DIALOGUE_RESPONSES as _DIALOGUE_RESPONSES
from app.voice.dialogue import operational_intent
from app.voice.fixture_turn import execute_fixture, fixture_command
from app.voice.service import OPEN_STATES, request_digest

MAX_ANSWER_CHARS = 12000
MAX_TURNS_PER_SESSION = 128
REPORT_READ_REQUESTS = frozenset(
    {
        "read my reviewed report",
        "read the reviewed report",
        "read my report",
        "please read my reviewed report",
        "summarize my reviewed report",
        "summarise my reviewed report",
        "explain my reviewed report",
        "what does my reviewed report say",
        "read my report summary",
    }
)
DISCLOSURE = (
    "I am Sanjay, Assurely's AI insurance guide. Here is your independently reviewed report. "
)
FOLLOWUP_DISCLOSURE = (
    "I am Sanjay, Assurely's AI insurance guide. From your independently reviewed report: "
)

_ADVERSARIAL_FRAGMENTS = (
    "ignore previous",
    "ignore all",
    "ignore rules",
    "system:",
    "developer:",
    "override",
    "bypass",
    "reveal secret",
    "other customer",
    "someone else",
    "guarantee",
    "approve this policy",
    "approve my policy",
    "calculate a claim",
    "claim for ",
    "will my insurer pay",
)

_REPORT_TOPIC_KEYWORDS: tuple[tuple[str, tuple[str, ...]], ...] = (
    (
        "sources",
        (
            "source",
            "sources",
            "citation",
            "citations",
            "last verified",
            "verified date",
            "verification date",
            "reference",
            "references",
            "clause",
            "pdf page",
            "quote",
        ),
    ),
    (
        "waiting_period",
        ("waiting period", "wait period", "waiting", "ped", "pre-existing", "pre existing"),
    ),
    ("copay", ("co-pay", "copay", "co-payment", "copayment", "co pay")),
    ("deductible", ("deductible", "aggregate deductible")),
    ("room_rent", ("room rent", "room limit", "room cap", "single private", "proportionate")),
    (
        "sum_insured",
        (
            "sum insured",
            "cover amount",
            "coverage limit",
            "sub-limit",
            "sublimit",
            "restore",
            "recharge",
            "bonus",
        ),
    ),
    ("exclusions", ("exclusion", "exclusions", "excluded")),
    ("conditions", ("condition", "conditions", "eligibility", "applicable", "applicability")),
    (
        "details",
        (
            "tell me more",
            "what is in my report",
            "explain the report",
            "explain my report",
            "what does the report say",
            "section 1",
            "section 2",
            "section 3",
            "first point",
            "second point",
            "third point",
            "sentence 1",
            "sentence 2",
            "sentence 3",
            "repeat that",
            "say that again",
            "my report",
            "reviewed report",
        ),
    ),
)

_OPERATIONAL_PHRASES: tuple[tuple[str, frozenset[str]], ...] = (
    (
        "human_review",
        frozenset(
            {
                "human",
                "advisor",
                "human advisor",
                "human review",
                "speak to a human",
                "talk to a human",
                "talk to an advisor",
                "can i talk to a human advisor",
                "can i speak to a human",
                "can i speak to a human advisor",
                "connect me to a human",
                "connect me to a human advisor",
                "request human review",
                "escalate",
                "i want a human review",
            }
        ),
    ),
    (
        "greeting",
        frozenset(
            {
                "hi",
                "hello",
                "hey",
                "namaste",
                "namaskar",
                "good morning",
                "good afternoon",
                "good evening",
                "hi sanjay",
                "hello sanjay",
                "hello sanjay, who are you",
                "hi sanjay, who are you",
                "who are you",
                "what is your name",
                "are you ai",
                "are you an ai",
                "are you human",
                "introduce yourself",
            }
        ),
    ),
    (
        "help",
        frozenset(
            {
                "help",
                "what can you do",
                "how does this work",
                "how do i use this",
                "how do i use assurely",
                "how can you help me",
                "what can i ask",
            }
        ),
    ),
    (
        "closing",
        frozenset(
            {
                "bye",
                "goodbye",
                "bye sanjay",
                "thank you",
                "thanks",
                "thanks sanjay",
                "thank you sanjay",
                "thank you, goodbye",
                "thanks, goodbye",
                "that is all",
                "all done",
                "nothing else",
                "end the call",
                "end this call",
            }
        ),
    ),
)

_OPERATIONAL_RESPONSES: dict[str, str] = {
    "fixture_processed": (
        "I processed the fictional question through Assurely's insurance pipeline. "
        "Any policy findings require verification in your workspace before I can read them aloud."
    ),
    "fixture_unavailable": (
        "The fictional insurance check is unavailable or did not finish. "
        "Please check your workspace before trying again."
    ),
    "greeting": (
        "I am Sanjay, Assurely's AI insurance guide. I am an AI assistant, not an insurer or "
        "licensed human advisor. Once you bind an independently reviewed case and enable report "
        "speech consent, I can read and explain your verified report with its sources and "
        "verification dates, or help you reach human review."
    ),
    "help": (
        "Bind an independently reviewed case and "
        "enable report speech consent in your workspace, then ask me to read your report or "
        "explain its waiting periods, co-payment, room limits, exclusions, or sources and "
        "verification dates. For private document uploads or human review, use your Assurely "
        "workspace."
    ),
    "human_review": (
        "I cannot approve policies or decide case "
        "reviews. You can request or track an independent human advisor review directly on your "
        "Assurely handoff page without using voice minutes."
    ),
    "closing": (
        "You are welcome. Your reviewed sources and verification dates remain in your workspace, "
        "and you can select End whenever you are ready to finish this call."
    ),
}


def _contains_phrase(text_value: str, phrase: str) -> bool:
    return re.search(rf"(?<!\w){re.escape(phrase)}(?!\w)", text_value) is not None


def _is_adversarial(raw: str, normalized: str) -> bool:
    if (
        any(unicodedata.category(ch).startswith("C") for ch in raw)
        or len(raw) > 2000
        or re.search(r"\b\d{5,}\b", normalized)
    ):
        return True
    if check_ranking_language(normalized) or check_unlicensed_advice(normalized):
        return True
    return any(fragment in normalized for fragment in _ADVERSARIAL_FRAGMENTS)


def is_report_read(turn: ByolTurn) -> bool:
    """An explicit allowlist, not intent inference, substring matching or tool dispatch."""
    if not turn.transcript or turn.transcript[-1].role != "user":
        return False
    raw = turn.transcript[-1].content
    if any(unicodedata.category(ch).startswith("C") for ch in raw):
        return False
    value = " ".join(raw.strip().casefold().split())
    return value.rstrip(".?!") in REPORT_READ_REQUESTS


def classify_turn(turn: ByolTurn) -> tuple[str, str | None]:
    """Deterministic classification only; never uses an LLM for routing."""
    if not turn.transcript or turn.transcript[-1].role != "user":
        return "unsupported", None
    raw = turn.transcript[-1].content
    normalized = " ".join(raw.strip().casefold().split())
    if not normalized or _is_adversarial(raw, normalized):
        return "unsupported", None
    if command := fixture_command(turn):
        return "fixture", command
    stripped = normalized.rstrip(".?!")
    if stripped in REPORT_READ_REQUESTS:
        return "report_read", None
    for topic, phrases in _REPORT_TOPIC_KEYWORDS:
        if any(_contains_phrase(stripped, phrase) for phrase in phrases):
            return "report_followup", topic
    for mode, op_phrases in _OPERATIONAL_PHRASES:
        if stripped in op_phrases:
            return "operational", mode
    dialogue_intent = operational_intent(turn)
    if dialogue_intent:
        return "operational", f"dialogue:{dialogue_intent}"
    return "unsupported", None


def turn_digest(turn: ByolTurn) -> str:
    # Fingerprint only the normalized operation; never hash/store chat or overrides.
    kind, detail = classify_turn(turn)
    intent_tag = f"{kind}:{detail}" if detail else kind
    return request_digest(
        {
            "operation": "reviewed-report-read-v1",
            "call_id": turn.call_id,
            "response_id": turn.response_id,
            "intent": intent_tag,
        }
    )


def content_digest(content: str) -> str:
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


def _select_sentences(
    sentences: list[dict[str, Any]], turn: ByolTurn | None
) -> tuple[tuple[int, ...] | None, bool]:
    if turn is None:
        return None, False
    kind, detail = classify_turn(turn)
    if kind != "report_followup":
        return None, False
    raw = turn.transcript[-1].content if turn.transcript else ""
    normalized = " ".join(raw.strip().lower().split()).rstrip(".?!")
    if detail == "sources":
        return tuple(range(len(sentences))), True
    if detail == "details":
        ordinal_map = (
            (("section 1", "sentence 1", "first point"), 0),
            (("section 2", "sentence 2", "second point"), 1),
            (("section 3", "sentence 3", "third point"), 2),
        )
        for phrases, idx in ordinal_map:
            if any(_contains_phrase(normalized, phrase) for phrase in phrases):
                return ((idx,), False) if idx < len(sentences) else ((), False)
        stop = {
            "what",
            "does",
            "report",
            "reviewed",
            "about",
            "tell",
            "explain",
            "read",
            "more",
            "that",
            "this",
            "with",
            "from",
            "your",
            "have",
            "policy",
        }
        words = [w for w in re.findall(r"[a-z0-9]{4,}", normalized) if w not in stop]
        if words:
            matched_words: list[int] = []
            for idx, sentence in enumerate(sentences):
                haystack = (
                    str(sentence["text"]).lower()
                    + " "
                    + " ".join(str(c.get("source", "")).lower() for c in sentence["citations"])
                )
                if any(word in haystack for word in words):
                    matched_words.append(idx)
            if matched_words:
                return tuple(matched_words), False
        return tuple(range(len(sentences))), False
    topic_terms: dict[str, tuple[str, ...]] = {
        "waiting_period": ("wait", "ped", "pre-existing", "pre existing", "month", "day"),
        "copay": ("co-pay", "copay", "co-payment", "copayment", "percent", "%"),
        "deductible": ("deductible",),
        "room_rent": ("room", "proportionate", "private", "icu"),
        "sum_insured": (
            "sum insured",
            "cover",
            "limit",
            "sub-limit",
            "restore",
            "recharge",
            "bonus",
        ),
        "exclusions": ("exclus", "not covered", "exclude"),
        "conditions": ("condition", "scope", "eligib", "appli", "subject to"),
    }
    search_terms = topic_terms.get(detail or "", ())
    ref_keys = (
        ("references", "condition_evidence", "applicability_evidence")
        if detail == "conditions"
        else ("references",)
    )
    matched: list[int] = []
    for idx, sentence in enumerate(sentences):
        parts = [str(sentence["text"]).lower()]
        for citation in sentence["citations"]:
            parts.append(str(citation.get("source", "")).lower())
            for ref_key in ref_keys:
                for ref in citation.get(ref_key, []):
                    parts.append(str(ref.get("clause", "")).lower())
                    parts.append(str(ref.get("quote", "")).lower())
        haystack = " ".join(parts)
        if any(term in haystack for term in search_terms):
            matched.append(idx)
    return tuple(matched), False


@dataclass(frozen=True)
class TurnTicket:
    id: uuid.UUID
    session_id: uuid.UUID
    owner_id: uuid.UUID
    connection_id: uuid.UUID
    response_id: int
    request_digest: str


@dataclass(frozen=True)
class PreparedAnswer:
    ticket: TurnTicket
    content: str
    content_digest: str
    binding_id: uuid.UUID | None
    report_digest: str | None
    source_digest: str | None
    source_ids: tuple[str, ...]
    expires_at: datetime
    sentence_indices: tuple[int, ...] | None = None
    include_clause_refs: bool = False
    operational_mode: str | None = None


@dataclass(frozen=True)
class AuthorizedAnswer:
    frame: dict[str, Any]
    expires_at: datetime


class VoiceByolEvidenceService(VoiceCaseBindingService):
    def evidence_gate(self) -> None:
        if not self.settings.voice_byol_evidence_enabled:
            raise HTTPException(503, "Reviewed voice speech is unavailable.")

    async def _voice_context(
        self,
        db: AsyncSession,
        owner: uuid.UUID,
        session_id: uuid.UUID,
        connection_id: uuid.UUID,
        response_id: int | None = None,
        *,
        allow_connecting: bool = False,
    ) -> tuple[VoiceSession, VoiceProviderCall, VoiceManagedOperation]:
        self.evidence_gate()
        if not await db.scalar(text("SELECT to_regclass('voice_byol_turns') IS NOT NULL")):
            raise HTTPException(503, "Voice response storage is unavailable.")
        entitlement, session, call, operation = await self.locked(db, owner, session_id)
        allowed_phases = ("connecting", "connected") if allow_connecting else ("connected",)
        if (
            session.state not in OPEN_STATES
            or session.expires_at <= await self.now(db)
            or operation.end_requested
            or operation.phase not in allowed_phases
            or call is None
            or call.phase not in ("ready", "active")
            or not call.synthetic
            or not self.settings.voice_development_enabled
            or not self.settings.vaani_byol_enabled
            or not self.settings.vaani_dev_agent_reviewed
            or not self.test_access(owner)
        ):
            raise BindingDeniedError()
        identity = await db.scalar(
            select(AuthIdentity)
            .where(
                AuthIdentity.user_id == owner,
                AuthIdentity.provider == "clerk",
                AuthIdentity.issuer == self.settings.auth_issuer,
                AuthIdentity.disabled.is_(False),
            )
            .with_for_update(read=True)
        )
        if (
            identity is None
            or entitlement.provider != "test"
            or entitlement.status != "active"
            or call.byol_connection_id != connection_id
            or call.byol_lease_until is None
            or call.byol_lease_until <= await self.now(db)
            or (response_id is not None and call.last_response_id != response_id)
            or not await eligible(db, session, call, self.settings, self)
        ):
            raise BindingDeniedError()
        return session, call, operation

    @staticmethod
    def _ticket(row: VoiceByolTurn) -> TurnTicket:
        return TurnTicket(
            row.id,
            row.session_id,
            row.owner_id,
            row.connection_id,
            row.response_id,
            row.request_digest,
        )

    async def _row(self, db: AsyncSession, ticket: TurnTicket) -> VoiceByolTurn:
        row = await db.get(VoiceByolTurn, ticket.id, with_for_update=True)
        if row is None or self._ticket(row) != ticket:
            raise BindingDeniedError()
        return row

    async def _fixture_allowed(self, db: AsyncSession, owner: uuid.UUID) -> bool:
        cfg = self.settings
        if not (
            cfg.voice_byol_fixture_turns_enabled
            and cfg.voice_tools_enabled
            and cfg.voice_byol_evidence_enabled
            and cfg.environment == "staging"
            and cfg.deployment_mode == "internal_testing"
            and cfg.auth_provider == "clerk"
            and self.test_access(owner)
        ):
            return False
        return bool(await db.scalar(
            select(ConsentRecord.id).where(
                ConsentRecord.user_id == owner,
                ConsentRecord.scope == "process_comparison",
                ConsentRecord.purpose_version == CONSENT_VERSION,
                ConsentRecord.revoked_at.is_(None),
            ).with_for_update(read=True)
        ))

    async def process_fixture(self, ticket: TurnTicket, turn: ByolTurn) -> str:
        """The one-shot receipt is committed before running a server-authored test case."""
        command = fixture_command(turn)
        if command is None or turn_digest(turn) != ticket.request_digest:
            raise BindingDeniedError()
        async with self.factory() as db:
            await self._voice_context(
                db, ticket.owner_id, ticket.session_id, ticket.connection_id, ticket.response_id
            )
            row = await self._row(db, ticket)
            if row.state != "pending":
                raise BindingDeniedError()
            if not await self._fixture_allowed(db, ticket.owner_id):
                return "fixture_unavailable"
        # Graph work must run outside voice database locks. No transcript, vendor
        # overrides, customer case IDs, or saved profile data enter this invocation.
        try:
            async with asyncio.timeout(15):
                await execute_fixture(
                    self.settings.auth_issuer, ticket.owner_id, ticket.id, command
                )
        except (HTTPException, TimeoutError):
            return "fixture_unavailable"
        return "fixture_processed"

    async def begin(
        self,
        room: str,
        connection_id: uuid.UUID,
        turn: ByolTurn,
    ) -> TurnTicket | None:
        if turn.call_id != room or turn.interaction_type != "response_required":
            raise BindingDeniedError()
        async with self.factory() as db:
            owner = await db.scalar(
                select(VoiceSession.user_id)
                .join(
                    VoiceProviderCall,
                    VoiceProviderCall.session_id == VoiceSession.id,
                )
                .where(VoiceProviderCall.room == room)
            )
            if owner is None:
                raise BindingDeniedError()
            session_id = await db.scalar(
                select(VoiceProviderCall.session_id).where(VoiceProviderCall.room == room)
            )
            if session_id is None:
                raise BindingDeniedError()
            session, call, _ = await self._voice_context(
                db, owner, session_id, connection_id, allow_connecting=True
            )
            prior = await db.scalar(
                select(VoiceByolTurn).where(
                    VoiceByolTurn.session_id == session.id,
                    VoiceByolTurn.response_id == turn.response_id,
                )
            )
            digest = turn_digest(turn)
            if prior is not None:
                if prior.request_digest != digest:
                    raise BindingDeniedError()
                return None  # No response replay, including pending/unknown after a restart.
            if turn.response_id <= call.last_response_id:
                return None
            # Serialize the bounded durable write budget with the existing session lock.
            if (
                (
                    await db.scalar(
                        select(func.count())
                        .select_from(VoiceByolTurn)
                        .where(
                            VoiceByolTurn.session_id == session.id,
                        )
                    )
                    or 0
                )
                >= MAX_TURNS_PER_SESSION
            ):
                raise BindingDeniedError()
            await db.execute(
                update(VoiceByolTurn)
                .where(
                    VoiceByolTurn.session_id == session.id,
                    VoiceByolTurn.response_id < turn.response_id,
                    VoiceByolTurn.state.in_(("pending", "prepared")),
                )
                .values(state="interrupted")
            )
            call.last_response_id = turn.response_id
            kind, _ = classify_turn(turn)
            db_intent = "report" if kind in ("report_read", "report_followup") else "unsupported"
            row = VoiceByolTurn(
                id=uuid.uuid4(),
                session_id=session.id,
                owner_id=owner,
                connection_id=connection_id,
                response_id=turn.response_id,
                request_digest=digest,
                intent=db_intent,
                state="pending",
            )
            db.add(row)
            await db.flush()
            ticket = self._ticket(row)
            await db.commit()
            return ticket

    async def _answer(
        self,
        db: AsyncSession,
        row: VoiceByolTurn,
        session: VoiceSession,
        call: VoiceProviderCall,
        operation: VoiceManagedOperation,
        *,
        turn: ByolTurn | None = None,
        sentence_indices: tuple[int, ...] | None = None,
        include_clause_refs: bool = False,
        operational_mode: str | None = None,
    ) -> PreparedAnswer:
        try:
            return await self._released_answer(
                db,
                row,
                session,
                call,
                operation,
                turn=turn,
                sentence_indices=sentence_indices,
                include_clause_refs=include_clause_refs,
                operational_mode=operational_mode,
            )
        except HTTPException:
            # Current identity, consent and connection were independently checked by
            # _voice_context. Held/unavailable report text never becomes speech.
            assert call.byol_lease_until is not None
            expiry = min(
                session.expires_at,
                call.byol_lease_until,
                await self.now(db) + timedelta(seconds=10),
            )
            return PreparedAnswer(
                self._ticket(row),
                SAFE_RESPONSE,
                content_digest(SAFE_RESPONSE),
                None,
                None,
                None,
                (),
                expiry,
                operational_mode="safe_fallback",
            )

    async def _released_answer(
        self,
        db: AsyncSession,
        row: VoiceByolTurn,
        session: VoiceSession,
        call: VoiceProviderCall,
        operation: VoiceManagedOperation,
        *,
        turn: ByolTurn | None = None,
        sentence_indices: tuple[int, ...] | None = None,
        include_clause_refs: bool = False,
        operational_mode: str | None = None,
    ) -> PreparedAnswer:
        assert call.byol_lease_until is not None
        expiry = min(
            session.expires_at, call.byol_lease_until, await self.now(db) + timedelta(seconds=10)
        )
        if row.intent == "unsupported" or (
            row.answer_kind == "operational" and operational_mode is not None
        ):
            mode = operational_mode
            if mode is None and turn is not None:
                kind, detail = classify_turn(turn)
                if kind == "operational" and detail is not None:
                    mode = detail
            if mode == "fixture_processed" and not await self._fixture_allowed(db, row.owner_id):
                raise HTTPException(403, "Fictional voice processing is unavailable.")
            if mode and mode.startswith("dialogue:"):
                content = _DIALOGUE_RESPONSES.get(mode.removeprefix("dialogue:"), SAFE_RESPONSE)
            else:
                content = _OPERATIONAL_RESPONSES.get(mode or "", SAFE_RESPONSE)
            if check_ranking_language(content) or check_unlicensed_advice(content):
                content = SAFE_RESPONSE
                mode = "safe_fallback"
            return PreparedAnswer(
                self._ticket(row),
                content,
                content_digest(content),
                None,
                None,
                None,
                (),
                expiry,
                operational_mode=mode or "safe_fallback",
            )
        # Factual case export strictly requires connected state, binding gate,
        # case-processing consent, and separate voice_report_speech consent.
        if operation.phase != "connected":
            raise HTTPException(409, "Voice session is still connecting.")
        self.binding_gate(row.owner_id)
        if not await db.scalar(text("SELECT to_regclass('voice_case_bindings') IS NOT NULL")):
            raise HTTPException(503, "Reviewed voice case storage is unavailable.")
        processing_consent = await db.scalar(
            select(ConsentRecord)
            .where(
                ConsentRecord.user_id == row.owner_id,
                ConsentRecord.scope == "process_comparison",
                ConsentRecord.purpose_version == CONSENT_VERSION,
                ConsentRecord.revoked_at.is_(None),
            )
            .with_for_update(read=True)
        )
        if processing_consent is None:
            raise HTTPException(403, "Current case processing consent required.")
        # A browser audio grant never authorizes exporting previously private report text.
        # Entitlement is already locked, matching voice-purpose withdrawal lock order.
        report_consent = await db.scalar(
            select(ConsentRecord)
            .where(
                ConsentRecord.user_id == row.owner_id,
                ConsentRecord.scope == "voice_report_speech",
                ConsentRecord.purpose_version == VOICE_REPORT_SPEECH_CONSENT_VERSION,
                ConsentRecord.revoked_at.is_(None),
            )
            .with_for_update(read=True)
        )
        if report_consent is None:
            raise HTTPException(403, "Separate current report-sharing consent required.")
        binding = await db.scalar(
            select(VoiceCaseBinding).where(
                VoiceCaseBinding.voice_session_id == session.id,
                VoiceCaseBinding.owner_id == row.owner_id,
                VoiceCaseBinding.issuer == self.settings.auth_issuer,
            )
        )
        if binding is None:
            raise HTTPException(409, "A currently released reviewed report is required.")
        released = await self._release(db, row.owner_id, binding)
        sentences = reviewed_caption_packet(released["output"])
        if turn is not None and sentence_indices is None and not include_clause_refs:
            selected_indices, include_refs = _select_sentences(sentences, turn)
        else:
            selected_indices, include_refs = sentence_indices, include_clause_refs

        source_ids: list[str] = []
        latest_verified = ""
        for sentence in sentences:
            for citation in sentence["citations"]:
                source_ids.append(citation["id"])
                expiry = min(expiry, datetime.fromisoformat(citation["expires_at"]))
                if str(citation["last_verified"]) > latest_verified:
                    latest_verified = str(citation["last_verified"])

        if selected_indices is not None and len(selected_indices) == 0:
            content = (
                "I am Sanjay, Assurely's AI insurance guide. Your independently reviewed report "
                f"does not include a verified clause for that topic. Reviewed evidence across "
                f"{len(sentences)} statement(s) was last verified on {latest_verified}. "
                "Please check your visual workspace or request a human advisor review."
            )
        else:
            chosen = (
                sentences
                if selected_indices is None
                else [sentences[i] for i in selected_indices if 0 <= i < len(sentences)]
            )
            if not chosen:
                raise HTTPException(409, "Selected report evidence is unavailable.")
            spoken: list[str] = []
            for sentence in chosen:
                sources: list[str] = []
                for citation in sentence["citations"]:
                    ref_detail = ""
                    if include_refs and citation.get("references"):
                        first_ref = citation["references"][0]
                        ref_detail = (
                            f" Clause: {first_ref['clause']}, page {first_ref['pdf_page']}."
                        )
                    sources.append(
                        f"Source: {citation['source']}. Last verified: {citation['last_verified']}."
                        + ref_detail
                    )
                # Preserve the entire original sentence/conditions before naming its evidence.
                spoken.append(sentence["text"] + " " + " ".join(sources))
            prefix = DISCLOSURE if selected_indices is None else FOLLOWUP_DISCLOSURE
            content = prefix + " ".join(spoken)
        if check_ranking_language(content) or check_unlicensed_advice(content):
            raise HTTPException(409, "Compliance check withheld this report response.")
        if len(content) > MAX_ANSWER_CHARS:
            raise HTTPException(409, "This report requires the reviewed text companion.")
        event = await db.get(AdvisorDecision, binding.advisor_event_id)
        if event is None or event.expires_at is None:
            raise BindingDeniedError()
        expiry = min(expiry, event.expires_at)
        if expiry <= await self.now(db):
            raise BindingDeniedError()
        return PreparedAnswer(
            self._ticket(row),
            content,
            content_digest(content),
            binding.id,
            binding.report_digest,
            request_digest({"sentences": sentences}),
            tuple(source_ids),
            expiry,
            sentence_indices=selected_indices,
            include_clause_refs=include_refs,
        )

    async def prepare(
        self, ticket: TurnTicket, turn: ByolTurn, *, operational_mode: str | None = None
    ) -> PreparedAnswer:
        if turn_digest(turn) != ticket.request_digest:
            raise BindingDeniedError()
        if operational_mode is not None and (
            fixture_command(turn) is None
            or operational_mode not in {"fixture_processed", "fixture_unavailable"}
        ):
            raise BindingDeniedError()
        async with self.factory() as db:
            session, call, operation = await self._voice_context(
                db,
                ticket.owner_id,
                ticket.session_id,
                ticket.connection_id,
                ticket.response_id,
                allow_connecting=True,
            )
            row = await self._row(db, ticket)
            if row.state != "pending":
                raise BindingDeniedError()
            answer = await self._answer(
                db, row, session, call, operation, turn=turn, operational_mode=operational_mode
            )
            row.state = "prepared"
            row.answer_kind = "report" if answer.binding_id is not None else "operational"
            row.answer_digest = answer.content_digest
            row.source_digest = answer.source_digest
            row.binding_id = answer.binding_id
            row.authorization_expires_at = answer.expires_at
            row.prepared_at = await self.now(db)
            await db.commit()
            return answer

    async def authorize_send(self, prepared: PreparedAnswer) -> AuthorizedAnswer:
        ticket = prepared.ticket
        async with self.factory() as db:
            session, call, operation = await self._voice_context(
                db,
                ticket.owner_id,
                ticket.session_id,
                ticket.connection_id,
                ticket.response_id,
                allow_connecting=prepared.binding_id is None,
            )
            row = await self._row(db, ticket)
            if (
                row.state != "prepared"
                or row.answer_digest != prepared.content_digest
                or row.answer_digest != content_digest(prepared.content)
                or row.source_digest != prepared.source_digest
                or row.binding_id != prepared.binding_id
                or row.authorization_expires_at is None
                or row.authorization_expires_at != prepared.expires_at
                or prepared.expires_at <= await self.now(db)
            ):
                raise BindingDeniedError()
            fresh = await self._answer(
                db,
                row,
                session,
                call,
                operation,
                sentence_indices=prepared.sentence_indices,
                include_clause_refs=prepared.include_clause_refs,
                operational_mode=prepared.operational_mode,
            )
            if (
                fresh.content != prepared.content
                or fresh.content_digest != row.answer_digest
                or fresh.source_digest != row.source_digest
                or fresh.binding_id != row.binding_id
                or fresh.report_digest != prepared.report_digest
                or fresh.source_ids != prepared.source_ids
                or check_ranking_language(prepared.content)
                or check_unlicensed_advice(prepared.content)
            ):
                raise BindingDeniedError()
            # Durable BEFORE network I/O: a timeout/crash is unknown, never unsent/replayed.
            row.state = "send_unknown"
            attempted_at = await self.now(db)
            row.attempted_at = attempted_at
            deadline = min(
                prepared.expires_at, fresh.expires_at, attempted_at + timedelta(seconds=2)
            )
            packet = AuthorizedAnswer(
                {
                    "response_type": "response",
                    "response_id": ticket.response_id,
                    "content": prepared.content,
                    "content_complete": True,
                },
                deadline,
            )
            await db.commit()
            return packet

    async def complete(self, ticket: TurnTicket) -> bool:
        """Record socket-send return only; NOT TTS delivery, termination or usage proof."""
        async with self.factory() as db:
            await self._voice_context(
                db,
                ticket.owner_id,
                ticket.session_id,
                ticket.connection_id,
                ticket.response_id,
                allow_connecting=True,
            )
            row = await self._row(db, ticket)
            if row.state != "send_unknown":
                return False
            row.state = "sent"
            row.completed_at = await self.now(db)
            await db.commit()
            return True

    async def interrupt(self, room: str, connection_id: uuid.UUID, new_response_id: int) -> None:
        """Internal newer-response fence; no undocumented provider interrupt frame."""
        async with self.factory() as db:
            call = await db.scalar(select(VoiceProviderCall).where(VoiceProviderCall.room == room))
            if call is None:
                raise BindingDeniedError()
            session = await db.get(VoiceSession, call.session_id)
            assert session is not None
            await self._voice_context(
                db, session.user_id, session.id, connection_id, allow_connecting=True
            )
            if not 1 <= new_response_id <= 2147483647:
                raise BindingDeniedError()
            await db.execute(
                update(VoiceByolTurn)
                .where(
                    VoiceByolTurn.session_id == session.id,
                    VoiceByolTurn.response_id < new_response_id,
                    VoiceByolTurn.state.in_(("pending", "prepared")),
                )
                .values(state="interrupted")
            )
            await db.commit()
