from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any, Literal

from pydantic import Field, model_validator

from app.db.policy_rule_draft import PeriodValue
from app.policy_assistant.contract_base import Command as Command
from app.policy_assistant.contract_base import Reference as Reference
from app.policy_assistant.life_contracts import LifeInputs, LifeReviewedRules

DOCUMENT_CONSENT_VERSION = "private-documents-2026-12-02"
LIFE_DOCUMENT_CONSENT_VERSION = "private-life-documents-2026-12-25"
MAX_PDF_BYTES = 4 * 1024 * 1024
DocumentKind = Literal["wording", "schedule", "cis", "endorsement", "employer", "claim_history"]
Topic = Literal[
    "waiting_period",
    "expense",
    "balance",
    "disclosures",
    "exclusions",
    "cis_compare",
    "employer_compare",
    "cashless",
    "unknown",
    "life_benefits",
    "life_exclusions",
    "life_declarations",
    "life_grace",
    "life_lapse",
    "life_revival",
]
FactName = Literal["base_ped_wait", "copay_basis_points", "sum_insured_paise", "room_cap_paise"]


class PolicyCommand(Command):
    request_key: uuid.UUID
    name: str = Field(min_length=1, max_length=100)
    employer: bool = False
    document_consent_version: Literal[
        "private-documents-2026-12-02", "private-life-documents-2026-12-25"
    ]
    product_kind: Literal["health", "life"] = "health"
    product_uin: str | None = Field(default=None, min_length=1, max_length=80)
    wording_version: str | None = Field(default=None, min_length=1, max_length=100)
    selected_option: str | None = Field(default=None, min_length=1, max_length=150)

    @model_validator(mode="after")
    def product_identity(self) -> PolicyCommand:
        identity = (self.product_uin, self.wording_version, self.selected_option)
        if self.product_kind == "life" and (not all(identity) or self.employer):
            raise ValueError("Life policies need product UIN, wording version and selected option")
        if self.product_kind == "health" and any(value is not None for value in identity):
            raise ValueError("Life product identity cannot be attached to a health policy")
        expected = (
            LIFE_DOCUMENT_CONSENT_VERSION if self.product_kind == "life"
            else DOCUMENT_CONSENT_VERSION
        )
        if self.document_consent_version != expected:
            raise ValueError("Accept the private-document purpose for this product type")
        return self


class UploadCommand(Command):
    request_key: uuid.UUID
    kind: DocumentKind
    filename: str = Field(min_length=1, max_length=120)
    content_base64: str = Field(min_length=1, max_length=5_592_408)


class Disclosure(Command):
    condition: str = Field(min_length=1, max_length=100)
    diagnosed_on: date | None = None
    treatment: str = Field(default="", max_length=300)
    disclosed_in_proposal: bool | None = None


class MemberCommand(Command):
    request_key: uuid.UUID
    name: str = Field(min_length=1, max_length=80)
    coverage_start: date | None = None
    disclosures: list[Disclosure] = Field(default_factory=list[Disclosure], max_length=30)
    disclosures_complete: bool = False


class WaitRule(Command):
    benefit: str = Field(default="PED", min_length=1, max_length=100)
    condition: str | None = Field(default=None, max_length=100)
    member_id: uuid.UUID | None = None
    period: PeriodValue
    anchor: Literal["member_coverage_start", "policy_start"] = "member_coverage_start"
    completion: Literal["anniversary"] = "anniversary"
    supersedes_base: bool = False
    references: list[Reference] = Field(min_length=1, max_length=10)


class ContinuityCredit(Command):
    member_id: uuid.UUID
    benefit: str = Field(default="PED", min_length=1, max_length=100)
    days: int = Field(strict=True, ge=0, le=36500)
    references: list[Reference] = Field(min_length=1, max_length=10)


class CoverageAnchor(Command):
    member_id: uuid.UUID | None = None
    anchor: Literal["member_coverage_start", "policy_start"]
    date: date
    references: list[Reference] = Field(min_length=1, max_length=10)


class ExpenseRules(Command):
    member_ids: list[uuid.UUID] = Field(min_length=1, max_length=30)
    eligibility_scope: str = Field(min_length=1, max_length=500)
    eligible_categories: list[str] = Field(min_length=1, max_length=30)
    excluded_categories: list[str] = Field(default_factory=list, max_length=30)
    copay_basis_points: int = Field(strict=True, ge=0, le=10000)
    deductible_paise: int = Field(strict=True, ge=0, le=10**12)
    deductible_basis: Literal["per_claim", "policy_year"]
    room_cap_per_day_paise: int | None = Field(strict=True, gt=0, le=10**10)
    proportionate_categories: list[str] = Field(max_length=30)
    order: Literal["eligibility_room_deductible_copay"]
    rounding: Literal["nearest_paise_half_up"]
    references: list[Reference] = Field(min_length=1, max_length=20)

    @model_validator(mode="after")
    def distinct_categories(self) -> ExpenseRules:
        all_categories = self.eligible_categories + self.excluded_categories
        if len(set(all_categories)) != len(all_categories):
            raise ValueError("Charge categories must be distinct")
        if not set(self.proportionate_categories) <= set(self.eligible_categories):
            raise ValueError("Proportionate categories must be eligible categories")
        if self.proportionate_categories and self.room_cap_per_day_paise is None:
            raise ValueError("Proportionate deductions require an explicit room cap")
        if self.room_cap_per_day_paise is not None and "room" not in self.eligible_categories:
            raise ValueError("A room-cap calculation requires the reviewed eligible room category")
        if len(set(self.member_ids)) != len(self.member_ids):
            raise ValueError("Duplicate expense member")
        return self


class CoverRules(Command):
    sum_insured_paise: int = Field(strict=True, gt=0, le=10**13)
    basis: Literal["individual", "family_floater"]
    policy_year_start: date
    policy_year_end: date
    member_ids: list[uuid.UUID] = Field(min_length=1, max_length=30)
    aggregate_deductible_paise: int = Field(strict=True, ge=0, le=10**12)
    aggregate_basis: Literal["shared", "per_member"]
    references: list[Reference] = Field(min_length=1, max_length=20)

    @model_validator(mode="after")
    def valid_year(self) -> CoverRules:
        if self.policy_year_end < self.policy_year_start:
            raise ValueError("Policy year end precedes its start")
        if len(set(self.member_ids)) != len(self.member_ids):
            raise ValueError("Duplicate covered member")
        return self


class ExclusionRule(Command):
    condition: str = Field(min_length=1, max_length=100)
    member_id: uuid.UUID | None = None
    effect: Literal["excluded", "covered", "review"]
    explanation: str = Field(min_length=1, max_length=1000)
    references: list[Reference] = Field(min_length=1, max_length=20)


class DocumentFact(Command):
    name: FactName
    value: str = Field(min_length=1, max_length=200)
    reference: Reference


class FactResolution(Command):
    name: FactName
    value: str = Field(min_length=1, max_length=200)
    reason: str = Field(min_length=1, max_length=500)
    references: list[Reference] = Field(min_length=2, max_length=20)


class DisclosureGuidance(Command):
    requirements: str = Field(min_length=1, max_length=1000)
    references: list[Reference] = Field(min_length=1, max_length=20)


class ReviewedRules(Command):
    document_match_confirmed: bool = False
    waits: list[WaitRule] = Field(default_factory=list[WaitRule], max_length=30)
    continuity_credits: list[ContinuityCredit] = Field(
        default_factory=list[ContinuityCredit], max_length=30
    )
    coverage_dates: list[CoverageAnchor] = Field(
        default_factory=list[CoverageAnchor], max_length=40
    )
    expense: ExpenseRules | None = None
    cover: CoverRules | None = None
    exclusions: list[ExclusionRule] = Field(default_factory=list[ExclusionRule], max_length=30)
    document_facts: list[DocumentFact] = Field(default_factory=list[DocumentFact], max_length=100)
    fact_resolutions: list[FactResolution] = Field(
        default_factory=list[FactResolution], max_length=10
    )
    disclosure_guidance: DisclosureGuidance | None = None
    unresolved: list[str] = Field(default_factory=list[str], max_length=30)


class ReviewCommand(Command):
    request_key: uuid.UUID
    revision: int = Field(strict=True, ge=1)
    action: Literal["approve", "revoke"]
    reason: str = Field(min_length=1, max_length=1000)
    rules: ReviewedRules | None = None
    life_rules: LifeReviewedRules | None = None
    expires_at: datetime | None = None


class BillLine(Command):
    category: str = Field(min_length=1, max_length=80)
    amount_paise: int = Field(strict=True, ge=0, le=10**12)


class ClaimHistoryItem(Command):
    reference: str = Field(min_length=1, max_length=100)
    member_id: uuid.UUID
    date: date
    eligible_paise: int = Field(strict=True, ge=0, le=10**12)
    paid_paise: int = Field(strict=True, ge=0, le=10**12)

    @model_validator(mode="after")
    def payment_within_claim(self) -> ClaimHistoryItem:
        if self.paid_paise > self.eligible_paise:
            raise ValueError("Claim paid amount exceeds its eligible amount")
        return self


class AnswerInputs(Command):
    coverage_start: date | None = None
    policy_start: date | None = None
    as_of: date | None = None
    benefit: str = Field(default="PED", max_length=100)
    condition: str | None = Field(default=None, max_length=100)
    disclosures: list[Disclosure] | None = Field(default=None, max_length=30)
    disclosures_complete: bool | None = None
    declared_credit_days: int | None = Field(default=None, strict=True, ge=0, le=36500)
    bill: list[BillLine] = Field(default_factory=list[BillLine], max_length=100)
    current_claim_reference: str | None = Field(default=None, min_length=1, max_length=100)
    room_days: int | None = Field(default=None, strict=True, ge=1, le=365)
    room_rate_paise: int | None = Field(default=None, strict=True, gt=0, le=10**10)
    history_confirmed: bool = False
    claims: list[ClaimHistoryItem] = Field(default_factory=list[ClaimHistoryItem], max_length=200)
    comparison_policy_id: uuid.UUID | None = None
    comparison_member_id: uuid.UUID | None = None
    hospital: str | None = Field(default=None, max_length=200)

    @model_validator(mode="after")
    def distinct_claims(self) -> AnswerInputs:
        if len({claim.reference for claim in self.claims}) != len(self.claims):
            raise ValueError("Duplicate claim references")
        return self


class QuestionCommand(Command):
    request_key: uuid.UUID
    member_id: uuid.UUID
    question: str = Field(min_length=1, max_length=4000)
    topic: Topic | None = None
    turn_id: uuid.UUID | None = None
    inputs: AnswerInputs = Field(default_factory=AnswerInputs)
    life_inputs: LifeInputs | None = None

    @model_validator(mode="after")
    def matching_member(self) -> QuestionCommand:
        if self.life_inputs is not None and self.life_inputs.member_id != self.member_id:
            raise ValueError("Life question inputs must reference the selected member")
        return self


def json_value(value: Any) -> Any:
    import json

    return json.loads(value.model_dump_json())
