"""Private life-policy facts. Construct only after the existing review/evidence gate.

These contracts are not public commands and do not grant review authority.
Persisted owner/document/reviewer state must be supplied by the private service.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import Field, model_validator

from app.policy_assistant.contract_base import Command, Reference

LifeTopic = Literal["benefits", "exclusions", "declarations", "grace", "lapse", "revival"]


class LifeDocumentBinding(Command):
    document_id: uuid.UUID
    kind: Literal["wording", "schedule", "endorsement"]
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")


class LifeRule(Command):
    topic: LifeTopic
    explanation: str = Field(min_length=1, max_length=2000)
    references: list[Reference] = Field(min_length=1, max_length=20)
    benefit_paise: int | None = Field(default=None, strict=True, gt=0, le=10**15)
    grace_days: int | None = Field(default=None, strict=True, ge=0, le=366)
    grace_last_day_included: bool | None = None
    revival_window_days: int | None = Field(default=None, strict=True, ge=0, le=36500)

    @model_validator(mode="after")
    def numeric_scope(self) -> LifeRule:
        if self.benefit_paise is not None and self.topic != "benefits":
            raise ValueError("Benefit amount belongs to the benefit rule")
        if (self.grace_days is not None or self.grace_last_day_included is not None) and (
            self.topic not in {"grace", "lapse"}
        ):
            raise ValueError("Grace convention belongs to grace/lapse rules")
        if self.revival_window_days is not None and self.topic != "revival":
            raise ValueError("Revival window belongs to revival rule")
        return self


class LifeReviewedRules(Command):
    product_uin: str = Field(min_length=1, max_length=80)
    wording_version: str = Field(min_length=1, max_length=100)
    selected_option: str = Field(min_length=1, max_length=150)
    revision: int = Field(strict=True, ge=1)
    documents: list[LifeDocumentBinding] = Field(min_length=2, max_length=20)
    rules: list[LifeRule] = Field(min_length=1, max_length=6)
    unresolved: list[str] = Field(default_factory=list, max_length=30)

    @model_validator(mode="after")
    def unique_bindings(self) -> LifeReviewedRules:
        ids = [item.document_id for item in self.documents]
        if len(set(ids)) != len(ids):
            raise ValueError("Duplicate document binding")
        if not {"wording", "schedule"} <= {item.kind for item in self.documents}:
            raise ValueError("Matching wording and schedule are required")
        if len({item.topic for item in self.rules}) != len(self.rules):
            raise ValueError("A topic must have one reviewed rule")
        if any(ref.document_id not in ids for rule in self.rules for ref in rule.references):
            raise ValueError("Every reference must belong to a bound document")
        kinds = {item.document_id: item.kind for item in self.documents}
        for rule in self.rules:
            if rule.benefit_paise is not None and not {"wording", "schedule"} <= {
                kinds[ref.document_id] for ref in rule.references
            }:
                raise ValueError("A benefit figure needs wording and selected schedule evidence")
        return self


class LifeEvidenceContext(Command):
    """Trusted persisted snapshot, never populated directly from an HTTP body."""

    owner_id: uuid.UUID
    requester_id: uuid.UUID
    reviewer_id: uuid.UUID
    member_id: uuid.UUID
    product_uin: str
    wording_version: str
    selected_option: str
    revision: int = Field(strict=True, ge=1)
    documents: list[LifeDocumentBinding]
    approved: bool
    exact_quotes_verified: bool
    approved_at: datetime
    expires_at: datetime
    last_verified: date
    insurer_revival_confirmed_on: date | None = None
    insurer_revival_reference: Reference | None = None


class LifeInputs(Command):
    topic: LifeTopic
    member_id: uuid.UUID
    as_of: date
    premium_due: date | None = None
    first_unpaid_premium_due: date | None = None
    premium_status: Literal["paid", "unpaid", "unknown"] = "unknown"
    insurer_status: Literal["in_force", "lapsed", "revived", "unknown"] = "unknown"
    insurer_status_as_of: date | None = None
    insurer_status_reference: Reference | None = None
