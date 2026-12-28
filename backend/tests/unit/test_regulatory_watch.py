import json
import sys
from email.message import Message
from io import BytesIO
from pathlib import Path
from urllib.request import Request

import pytest

from app.ops import regulatory_watch
from app.ops.regulatory_watch import OfficialRedirect, parse_index, record_check, snapshot_digest

FIRST = '<a href="/documents/first">Health circular A</a>'
SECOND = '<a href="/documents/second">Health notice B</a>'


def test_index_only_accepts_official_https_links() -> None:
    html = FIRST + '<a href="/documents/bap-migration.pdf">Migration of Health Returns.pdf</a>'
    html += '<a href="https://evil.example/notice">Notice</a>'
    html += '<a href="javascript:alert(1)">Circular</a>'
    html += '<a href="/circulars">All circulars</a>'
    entries = parse_index(html)
    assert len(entries) == 2
    assert {item["url"] for item in entries.values()} == {
        "https://irdai.gov.in/documents/first",
        "https://irdai.gov.in/documents/bap-migration.pdf",
    }
    with pytest.raises(ValueError, match="No identifiable"):
        parse_index("<html>Temporary error</html>")


def test_watch_preserves_baseline_until_exact_snapshot_is_reviewed(tmp_path: Path) -> None:
    initial = record_check(tmp_path, FIRST, "2026-12-26T00:00:00Z")
    assert initial["status"] == "baseline_required"
    assert initial["added"][0]["title"] == "Health circular A"
    assert not (tmp_path / "baseline.json").exists()
    acknowledged = record_check(tmp_path, FIRST, "later", initial["snapshot_digest"])
    assert acknowledged["status"] == "acknowledged"
    baseline = (tmp_path / "baseline.json").read_text(encoding="utf-8")
    assert record_check(tmp_path, FIRST, "later")["status"] == "unchanged"
    changed = record_check(tmp_path, FIRST + SECOND, "later")
    assert changed["status"] == "review_required"
    assert changed["added"][0]["title"] == "Health notice B"
    assert (tmp_path / "baseline.json").read_text(encoding="utf-8") == baseline
    with pytest.raises(ValueError, match="digest"):
        record_check(tmp_path, FIRST + SECOND, "later", "wrong")
    digest = snapshot_digest(parse_index(FIRST + SECOND))
    assert record_check(tmp_path, FIRST + SECOND, "later", digest)["status"] == "acknowledged"
    assert record_check(tmp_path, FIRST + SECOND, "later")["status"] == "unchanged"
    report = json.loads((tmp_path / "report.json").read_text(encoding="utf-8"))
    assert report["legal_status"] == "unverified"


@pytest.mark.parametrize("target", [
    "http://irdai.gov.in/circulars", "https://evil.example/circulars",
    "https://irdai.gov.in@evil.example/circulars", "https://irdai.gov.in:444/circulars",
])
def test_redirect_rejects_non_official_targets(target: str) -> None:
    with pytest.raises(ValueError, match="official"):
        OfficialRedirect().redirect_request(Request("https://irdai.gov.in/circulars"), None,
                                            302, "Found", {}, target)


def test_official_redirect_is_allowed() -> None:
    request = OfficialRedirect().redirect_request(Request("https://irdai.gov.in/circulars"),
                                                 None, 302, "Found", {},
                                                 "https://irdai.gov.in/circulars/")
    assert request is not None
    assert request.full_url == "https://irdai.gov.in/circulars/"


@pytest.mark.parametrize("stored", [[], {}, {"source": "wrong", "entries": {}},
                                    {"source": "https://irdai.gov.in/circulars", "entries": {
                                        "bad": {"title": "Forged", "url": "https://evil.example"}}}])
def test_invalid_baseline_is_never_replaced(tmp_path: Path, stored: object) -> None:
    baseline = tmp_path / "baseline.json"
    baseline.write_text(json.dumps(stored), encoding="utf-8")
    with pytest.raises(ValueError, match="Invalid baseline"):
        record_check(tmp_path, FIRST, "now")
    assert json.loads(baseline.read_text(encoding="utf-8")) == stored


def test_cache_loss_requires_review_again(tmp_path: Path) -> None:
    digest = snapshot_digest(parse_index(FIRST))
    record_check(tmp_path, FIRST, "now", digest)
    (tmp_path / "baseline.json").unlink()
    assert record_check(tmp_path, FIRST + SECOND, "later")["status"] == "baseline_required"
    assert not (tmp_path / "baseline.json").exists()


def test_cli_distinguishes_review_and_unavailability(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(sys, "argv", ["watch", "--state-dir", str(tmp_path)])
    monkeypatch.setattr(regulatory_watch, "fetch_index", lambda: FIRST)
    assert regulatory_watch.main() == 1
    digest = snapshot_digest(parse_index(FIRST))
    monkeypatch.setattr(sys, "argv", ["watch", "--state-dir", str(tmp_path),
                                     "--acknowledge-digest", digest])
    assert regulatory_watch.main() == 0
    monkeypatch.setattr(sys, "argv", ["watch", "--state-dir", str(tmp_path)])
    monkeypatch.setattr(regulatory_watch, "fetch_index", lambda: FIRST + SECOND)
    assert regulatory_watch.main() == 1

    def unavailable() -> str:
        raise OSError("synthetic failure")

    monkeypatch.setattr(regulatory_watch, "fetch_index", unavailable)
    assert regulatory_watch.main() == 2
    report = json.loads((tmp_path / "report.json").read_text(encoding="utf-8"))
    assert report["status"] == "unavailable"
    assert record_check(tmp_path, FIRST, "later")["status"] == "unchanged"


DOCUMENT = "https://irdai.gov.in/documents/official.pdf"
HASH_A = "a" * 64
HASH_B = "b" * 64


def test_document_hashes_require_review_and_are_bound_to_digest(tmp_path: Path) -> None:
    first = {DOCUMENT: HASH_A}
    initial = record_check(tmp_path, FIRST, "now", documents=first)
    assert initial["documents_added"] == [{"url": DOCUMENT, "sha256": HASH_A}]
    record_check(tmp_path, FIRST, "now", initial["snapshot_digest"], first)
    baseline = (tmp_path / "baseline.json").read_text(encoding="utf-8")
    changed = record_check(tmp_path, FIRST, "later", documents={DOCUMENT: HASH_B})
    assert changed["status"] == "review_required"
    assert changed["documents_changed"] == [
        {"url": DOCUMENT, "previous_sha256": HASH_A, "sha256": HASH_B}
    ]
    assert (tmp_path / "baseline.json").read_text(encoding="utf-8") == baseline
    with pytest.raises(ValueError, match="digest"):
        record_check(tmp_path, FIRST, "later", initial["snapshot_digest"], {DOCUMENT: HASH_B})
    removed = record_check(tmp_path, FIRST, "later", documents={})
    assert removed["documents_removed"] == [{"url": DOCUMENT, "sha256": HASH_A}]
    with pytest.raises(ValueError, match="configuration"):
        record_check(tmp_path, FIRST, "later")
    assert record_check(tmp_path, FIRST, "later", changed["snapshot_digest"],
                        {DOCUMENT: HASH_B})["status"] == "acknowledged"


@pytest.mark.parametrize("url", [
    "http://irdai.gov.in/documents/file.pdf", "https://evil.example/documents/file.pdf",
    "https://irdai.gov.in@evil.example/documents/file.pdf", "https://irdai.gov.in/circulars",
    "https://irdai.gov.in/documents/%2e%2e/private", "https://irdai.gov.in/documents/a#fragment",
    "https://irdai.gov.in/documents/a\nb",
])
def test_document_allowlist_rejects_unsafe_urls(url: str) -> None:
    with pytest.raises(ValueError):
        regulatory_watch.validate_document_urls([url])


def test_document_allowlist_rejects_duplicates_and_excess() -> None:
    with pytest.raises(ValueError):
        regulatory_watch.validate_document_urls([DOCUMENT, DOCUMENT])
    with pytest.raises(ValueError):
        regulatory_watch.validate_document_urls([DOCUMENT] * 6)


class FakePdf(BytesIO):
    status = 200

    def __init__(self, content: bytes, content_type: str, length: str | None = None) -> None:
        super().__init__(content)
        self.headers = Message()
        self.headers["Content-Type"] = content_type
        if length is not None:
            self.headers["Content-Length"] = length


class FakeOpener:
    def __init__(self, response: FakePdf) -> None:
        self.response = response

    def open(self, request: Request, timeout: int) -> FakePdf:
        assert request.full_url == DOCUMENT
        assert timeout == 10
        return self.response


def test_document_hash_requires_complete_pdf(monkeypatch: pytest.MonkeyPatch) -> None:
    import hashlib

    pdf = b"%PDF-1.7\nsynthetic\n%%EOF\n"
    monkeypatch.setattr(regulatory_watch, "build_opener",
                        lambda *_: FakeOpener(FakePdf(pdf, "application/pdf", str(len(pdf)))))
    assert regulatory_watch.fetch_document_hash(DOCUMENT) == hashlib.sha256(pdf).hexdigest()


@pytest.mark.parametrize(("content", "content_type", "length"), [
    (b"<html>error</html>", "text/html", None),
    (b"not a PDF", "application/pdf", None),
    (b"%PDF-truncated", "application/pdf", None),
    (b"%PDF-short", "application/pdf", "99"),
    (b"%PDF-short", "application/pdf", "8000001"),
])
def test_invalid_pdf_never_becomes_a_hash(
    monkeypatch: pytest.MonkeyPatch, content: bytes, content_type: str, length: str | None
) -> None:
    monkeypatch.setattr(regulatory_watch, "build_opener",
                        lambda *_: FakeOpener(FakePdf(content, content_type, length)))
    with pytest.raises(ValueError):
        regulatory_watch.fetch_document_hash(DOCUMENT)


def test_failed_document_fetch_never_advances_baseline(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    config = tmp_path / "documents.json"
    config.write_text(json.dumps([DOCUMENT]), encoding="utf-8")
    initial = record_check(tmp_path, FIRST, "now", documents={DOCUMENT: HASH_A})
    record_check(tmp_path, FIRST, "now", initial["snapshot_digest"], {DOCUMENT: HASH_A})
    baseline = (tmp_path / "baseline.json").read_text(encoding="utf-8")

    def fail(_url: str) -> str:
        raise OSError("synthetic failure")

    monkeypatch.setattr(regulatory_watch, "fetch_document_hash", fail)
    monkeypatch.setattr(regulatory_watch, "fetch_index", lambda: FIRST)
    monkeypatch.setattr(sys, "argv", ["watch", "--state-dir", str(tmp_path),
                                     "--documents", str(config)])
    assert regulatory_watch.main() == 2
    assert (tmp_path / "baseline.json").read_text(encoding="utf-8") == baseline
