"""Pure validation and mutation decisions for a future owner-scoped scenario store.

The caller must supply a verified principal, a current consent receipt and state
loaded under that owner's lock. This module does not authenticate or persist.
"""
from __future__ import annotations

import hashlib
import json
import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

PURPOSE_VERSION = "fictional-scenario-history-2026-12-26"
MAX_ENTRIES = 10
MAX_REVISION = 2**63 - 1
Rupees = Annotated[int, Field(strict=True, ge=0, le=100_000_000)]
Revision = Annotated[int, Field(strict=True, ge=0, le=MAX_REVISION)]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)


class Scenario(Contract):
    version: Literal[1]
    bill: Rupees
    non_payable: Rupees = Field(alias="nonPayable")
    deductible: Rupees
    copay: float = Field(strict=True, ge=0, le=100, allow_inf_nan=False)
    remaining: Rupees
    premium: Rupees

    @field_validator("version", mode="before")
    @classmethod
    def exact_version(cls, value: object) -> object:
        if type(value) is not int:
            raise ValueError("Use scenario version 1.")
        return value

    @field_validator("copay")
    @classmethod
    def precision(cls, value: float) -> float:
        if abs(round(value * 100) - value * 100) > 0.000001:
            raise ValueError("Co-payment supports two decimal places.")
        return value

    @model_validator(mode="after")
    def valid_bill(self) -> Scenario:
        if self.non_payable > self.bill:
            raise ValueError("Non-payables cannot exceed the bill.")
        return self


class Comparison(Contract):
    premium: str
    non_payable: str = Field(alias="nonPayable")
    deductible: str
    copay: str
    remaining: str

    @field_validator("premium", "non_payable", "deductible", "remaining")
    @classmethod
    def amount(cls, value: str) -> str:
        if not value.isascii() or not value.isdigit() or len(value) > 9:
            raise ValueError("Use whole rupees.")
        number = int(value)
        if number > 100_000_000:
            raise ValueError("Amount exceeds the limit.")
        return str(number)

    @field_validator("copay")
    @classmethod
    def percentage(cls, value: str) -> str:
        parts = value.split(".")
        if (len(parts) > 2 or not all(part.isascii() and part.isdigit() for part in parts)
                or len(parts[0]) > 3 or (len(parts) == 2 and len(parts[1]) > 2)):
            raise ValueError("Use a percentage with up to two decimal places.")
        whole = int(parts[0])
        fraction = int(parts[1].ljust(2, "0")) if len(parts) == 2 else 0
        if whole * 100 + fraction > 10_000:
            raise ValueError("Co-payment exceeds 100%.")
        return f"{whole}.{fraction:02d}".rstrip("0").rstrip(".")


class SavedScenario(Contract):
    label: str = Field(min_length=1, max_length=40)
    scenario: Scenario
    comparison: Comparison | None

    @field_validator("label")
    @classmethod
    def plain_label(cls, value: str) -> str:
        if not value.strip() or any(ord(char) < 32 or ord(char) == 127 for char in value):
            raise ValueError("Use a short fictional label without control characters.")
        return value

class Entry(Contract):
    id: uuid.UUID
    value: SavedScenario


class HistoryState(Contract):
    owner_id: uuid.UUID
    revision: Revision
    entries: tuple[Entry, ...] = Field(default=(), max_length=MAX_ENTRIES)

    @field_validator("entries")
    @classmethod
    def unique_ids(cls, value: tuple[Entry, ...]) -> tuple[Entry, ...]:
        if len({entry.id for entry in value}) != len(value):
            raise ValueError("Duplicate scenario IDs.")
        return value


class Consent(Contract):
    owner_id: uuid.UUID
    purpose_version: str
    granted: bool = Field(strict=True)


class Upsert(Contract):
    action: Literal["upsert"]
    request_key: uuid.UUID
    expected_revision: Revision
    entry: Entry


class Delete(Contract):
    action: Literal["delete"]
    request_key: uuid.UUID
    expected_revision: Revision
    entry_id: uuid.UUID


class Receipt(Contract):
    owner_id: uuid.UUID
    request_key: uuid.UUID
    request_digest: str
    resulting_revision: Revision


class Decision(Contract):
    # A replay returns the original receipt and requires a fresh read for state.
    state: HistoryState | None
    receipt: Receipt
    replayed: bool


class HistoryError(ValueError):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def require_owner(state: HistoryState, principal: uuid.UUID) -> None:
    if state.owner_id != principal:
        raise HistoryError("not_found")


def require_consent(principal: uuid.UUID, consent: Consent | None) -> None:
    if (consent is None or consent.owner_id != principal or not consent.granted
            or consent.purpose_version != PURPOSE_VERSION):
        raise HistoryError("consent_required")


def read_history(
    state: HistoryState, principal: uuid.UUID, consent: Consent | None,
) -> tuple[Entry, ...]:
    require_owner(state, principal)
    require_consent(principal, consent)
    return state.entries


def decide_mutation(
    state: HistoryState,
    principal: uuid.UUID,
    consent: Consent | None,
    command: Upsert | Delete,
    receipt: Receipt | None = None,
) -> Decision:
    require_owner(state, principal)
    # Deletion remains available after consent withdrawal.
    if isinstance(command, Upsert):
        require_consent(principal, consent)
    payload = json.dumps(
        {"owner": str(principal), "command": command.model_dump(mode="json", by_alias=True)},
        sort_keys=True, separators=(",", ":"), allow_nan=False,
    )
    digest = hashlib.sha256(payload.encode()).hexdigest()
    if receipt is not None:
        if (receipt.owner_id != principal or receipt.request_key != command.request_key
                or receipt.request_digest != digest):
            raise HistoryError("request_conflict")
        return Decision(state=None, receipt=receipt, replayed=True)
    if command.expected_revision != state.revision or state.revision == MAX_REVISION:
        raise HistoryError("revision_conflict")
    entries = list(state.entries)
    if isinstance(command, Upsert):
        index = next((i for i, entry in enumerate(entries) if entry.id == command.entry.id), None)
        if index is None:
            if len(entries) >= MAX_ENTRIES:
                raise HistoryError("history_full")
            entries.append(command.entry)
        else:
            entries[index] = command.entry
    else:
        index = next((i for i, entry in enumerate(entries) if entry.id == command.entry_id), None)
        if index is None:
            raise HistoryError("not_found")
        entries.pop(index)
    revision = state.revision + 1
    updated = HistoryState(owner_id=principal, revision=revision, entries=tuple(entries))
    result = Receipt(owner_id=principal, request_key=command.request_key,
                     request_digest=digest, resulting_revision=revision)
    return Decision(state=updated, receipt=result, replayed=False)
