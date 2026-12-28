import uuid

import pytest
from pydantic import ValidationError

from app.ops.scenario_history import (
    MAX_ENTRIES,
    PURPOSE_VERSION,
    Consent,
    Delete,
    Entry,
    HistoryError,
    HistoryState,
    SavedScenario,
    Upsert,
    decide_mutation,
    read_history,
)


def uid(value: int) -> uuid.UUID:
    return uuid.UUID(int=value)


def example() -> dict:
    return {
        "label": "Fictional A",
        "scenario": {"version": 1, "bill": 500000, "nonPayable": 50000, "deductible": 25000,
                     "copay": 10, "remaining": 500000, "premium": 18000},
        "comparison": {"premium": "24000", "nonPayable": "30000", "deductible": "15000",
                       "copay": "5.00", "remaining": "600000"},
    }


def state() -> HistoryState:
    return HistoryState(owner_id=uid(1), revision=0)


def consent() -> Consent:
    return Consent(owner_id=uid(1), purpose_version=PURPOSE_VERSION, granted=True)


def command(revision: int = 0, key: int = 10, entry_id: int = 20) -> Upsert:
    return Upsert(action="upsert", request_key=uid(key), expected_revision=revision,
                  entry=Entry(id=uid(entry_id), value=SavedScenario.model_validate(example())))


def test_owner_consent_and_revision_are_required() -> None:
    with pytest.raises(HistoryError, match="not_found"):
        read_history(state(), uid(2), consent())
    with pytest.raises(HistoryError, match="consent_required"):
        read_history(state(), uid(1), None)
    with pytest.raises(HistoryError, match="consent_required"):
        decide_mutation(state(), uid(1), consent().model_copy(update={"granted": False}), command())
    with pytest.raises(HistoryError, match="consent_required"):
        old = consent().model_copy(update={"purpose_version": "old"})
        decide_mutation(state(), uid(1), old, command())
    with pytest.raises(HistoryError, match="consent_required"):
        other = consent().model_copy(update={"owner_id": uid(2)})
        decide_mutation(state(), uid(1), other, command())
    with pytest.raises(HistoryError, match="revision_conflict"):
        decide_mutation(state(), uid(1), consent(), command(revision=1))


def test_replay_is_bound_to_owner_key_and_payload() -> None:
    first = decide_mutation(state(), uid(1), consent(), command())
    assert first.state is not None and first.state.revision == 1
    replay = decide_mutation(first.state, uid(1), consent(), command(), first.receipt)
    assert replay.replayed and replay.state is None and replay.receipt == first.receipt
    with pytest.raises(HistoryError, match="request_conflict"):
        decide_mutation(first.state, uid(1), consent(), command(entry_id=21), first.receipt)
    with pytest.raises(HistoryError, match="request_conflict"):
        decide_mutation(first.state, uid(1), consent(), command(),
                        first.receipt.model_copy(update={"owner_id": uid(2)}))


def test_delete_after_revocation_and_reject_cross_account() -> None:
    first = decide_mutation(state(), uid(1), consent(), command())
    assert first.state is not None
    delete = Delete(action="delete", request_key=uid(11), expected_revision=1, entry_id=uid(20))
    with pytest.raises(HistoryError, match="not_found"):
        decide_mutation(first.state, uid(2), None, delete)
    result = decide_mutation(first.state, uid(1), None, delete)
    assert result.state is not None and result.state.entries == () and result.state.revision == 2
    with pytest.raises(HistoryError, match="not_found"):
        repeated = delete.model_copy(update={"expected_revision": 2})
        decide_mutation(result.state, uid(1), None, repeated)


def test_capacity_allows_updates_but_rejects_new_entries() -> None:
    entries = tuple(Entry(id=uid(100 + i), value=command().entry.value) for i in range(MAX_ENTRIES))
    full = HistoryState(owner_id=uid(1), revision=7, entries=entries)
    with pytest.raises(HistoryError, match="history_full"):
        decide_mutation(full, uid(1), consent(), command(revision=7))
    result = decide_mutation(full, uid(1), consent(), command(revision=7, entry_id=100))
    assert result.state is not None and len(result.state.entries) == MAX_ENTRIES
    with pytest.raises(ValidationError, match="Duplicate scenario IDs"):
        HistoryState(owner_id=uid(1), revision=0, entries=(entries[0], entries[0]))


@pytest.mark.parametrize(("field", "value"), [
    ("version", True), ("bill", True), ("bill", -1), ("nonPayable", 500001),
    ("copay", float("nan")), ("copay", 100.01), ("copay", 1.234),
])
def test_invalid_scenarios_are_rejected(field: str, value: object) -> None:
    data = example()
    data["scenario"][field] = value
    with pytest.raises(ValidationError):
        SavedScenario.model_validate(data)


def test_wire_aliases_and_strict_comparison_validation() -> None:
    parsed = SavedScenario.model_validate(example())
    wire = parsed.model_dump(mode="json", by_alias=True)
    assert wire["scenario"]["nonPayable"] == 50000
    assert wire["comparison"]["copay"] == "5"
    data = example()
    data["comparison"]["premium"] = "1e5"
    with pytest.raises(ValidationError):
        SavedScenario.model_validate(data)
    data = example()
    data["scenario"]["private_note"] = "not allowed"
    with pytest.raises(ValidationError):
        SavedScenario.model_validate(data)
