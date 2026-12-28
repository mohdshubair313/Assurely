import hashlib
import json
from pathlib import Path

import pytest
from pypdf import PdfWriter

from tools.audit_policy_evidence import audit


def fixture_archive(root: Path) -> tuple[Path, Path]:
    archive, plans = root / "archive", root / "plans"
    archive.mkdir()
    plans.mkdir()
    pdf = archive / "sample-wording.pdf"
    writer = PdfWriter()
    writer.add_blank_page(width=100, height=100)
    writer.write(pdf)
    digest = hashlib.sha256(pdf.read_bytes()).hexdigest()
    (archive / "source-manifest.json").write_text(json.dumps({"sources": [{
        "product": "sample", "source_id": "wording", "file": pdf.name, "sha256": digest,
        "matches_archive": False, "page_count": 1,
    }]}), encoding="utf-8")
    (plans / "sample.json").write_text(json.dumps({
        "sources": [{"id": "wording", "sha256": digest, "page_count": 1}], "sections": [],
    }), encoding="utf-8")
    (plans / "inventory.json").write_text('{"sources": []}', encoding="utf-8")
    return archive, plans


def test_archive_integrity_does_not_approve_sources(tmp_path: Path) -> None:
    archive, plans = fixture_archive(tmp_path)
    result = audit(archive, plans)
    assert result["archive_checks"][0]["archive_hash_matches"] is True
    assert result["archive_checks"][0]["page_count_matches"] is True
    assert result["plan_checks"][0]["extraction"] == "passed"
    assert len(result["plan_checks"]) == 1
    assert result["production_approved"] is False


def test_drift_blocks_plan_and_unsafe_paths_fail(tmp_path: Path) -> None:
    archive, plans = fixture_archive(tmp_path)
    (archive / "sample-wording.pdf").write_bytes(b"changed")
    result = audit(archive, plans)
    assert result["archive_checks"][0]["archive_hash_matches"] is False
    assert result["plan_checks"][0]["extraction"] == "blocked"
    manifest = archive / "source-manifest.json"
    content = json.loads(manifest.read_text(encoding="utf-8"))
    content["sources"][0]["file"] = "../outside.pdf"
    manifest.write_text(json.dumps(content), encoding="utf-8")
    with pytest.raises(ValueError, match="Invalid archive filename"):
        audit(archive, plans)


def test_page_count_mismatch_blocks_extraction(tmp_path: Path) -> None:
    archive, plans = fixture_archive(tmp_path)
    manifest = archive / "source-manifest.json"
    content = json.loads(manifest.read_text(encoding="utf-8"))
    content["sources"][0]["page_count"] = 2
    manifest.write_text(json.dumps(content), encoding="utf-8")
    result = audit(archive, plans)
    assert result["archive_checks"][0]["page_count_matches"] is False
    assert result["plan_checks"][0]["extraction"] == "blocked"
