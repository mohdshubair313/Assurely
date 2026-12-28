"""Monitor public IRDAI index links for review. Never infer legal applicability."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import tempfile
import time
from datetime import UTC, datetime
from html.parser import HTMLParser
from http.client import HTTPException
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urljoin, urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

SOURCE = "https://irdai.gov.in/circulars"
MAX_BYTES = 2_000_000
MAX_DOCUMENT_BYTES = 8_000_000
MAX_DOCUMENTS = 5
KEYWORDS = re.compile(r"\b(circular|notification|regulation|notice)s?\b", re.I)


class IndexParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.href: str | None = None
        self.parts: list[str] = []
        self.items: set[tuple[str, str]] = set()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "a":
            self.href = dict(attrs).get("href")
            self.parts = []

    def handle_data(self, data: str) -> None:
        if self.href:
            self.parts.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag != "a" or not self.href:
            return
        title = " ".join(" ".join(self.parts).split())[:300]
        url = urlsplit(urljoin(SOURCE, self.href))
        # Navigation links do not establish that an instrument was published.
        is_pdf = url.path.lower().endswith(".pdf") or title.lower().endswith(".pdf")
        if ((KEYWORDS.search(title) or is_pdf) and url.scheme == "https" and
                url.netloc == "irdai.gov.in" and url.path.startswith("/documents/")):
            self.items.add((title, urlunsplit((url.scheme, url.netloc, url.path, url.query, ""))))
        self.href = None
        self.parts = []


class OfficialRedirect(HTTPRedirectHandler):
    max_redirections = 3
    max_repeats = 1

    def redirect_request(self, req: Any, fp: Any, code: int, msg: str,
                         headers: Any, newurl: str) -> Request | None:
        target = urlsplit(newurl)
        if target.scheme != "https" or target.netloc != "irdai.gov.in":
            raise ValueError("Index redirect left the official HTTPS host")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class NoDocumentRedirect(HTTPRedirectHandler):
    def redirect_request(self, req: Any, fp: Any, code: int, msg: str,
                         headers: Any, newurl: str) -> None:
        return None


def validate_document_urls(value: Any) -> list[str]:
    if not isinstance(value, list) or len(value) > MAX_DOCUMENTS:
        raise ValueError("Document allowlist must contain at most five official URLs")
    urls: list[str] = []
    for url in value:
        if (not isinstance(url, str) or len(url) > 2048
                or any(character.isspace() or ord(character) < 32 for character in url)):
            raise ValueError("Invalid document URL")
        parsed = urlsplit(url)
        path = unquote(parsed.path)
        if (parsed.scheme != "https" or parsed.netloc != "irdai.gov.in"
                or not path.startswith("/documents/") or parsed.fragment
                or "\\" in path or ".." in path.split("/") or url in urls):
            raise ValueError("Invalid or duplicate official document URL")
        urls.append(url)
    return urls


def fetch_document_hash(url: str) -> str:
    # Callers pass only URLs from the explicit configuration, never index links.
    validate_document_urls([url])
    request = Request(url, headers={"User-Agent": "Assurely-Regulatory-Review/1.0",
                                    "Accept": "application/pdf"})
    deadline = time.monotonic() + 20
    with build_opener(NoDocumentRedirect()).open(request, timeout=10) as response:
        if response.status != 200 or response.headers.get_content_type() != "application/pdf":
            raise ValueError("Unexpected document response")
        length = response.headers.get("Content-Length")
        if length is not None and (not length.isdecimal() or int(length) > MAX_DOCUMENT_BYTES):
            raise ValueError("Invalid or oversized document")
        digest = hashlib.sha256()
        count = 0
        prefix = b""
        tail = b""
        read_chunk = getattr(response, "read1", response.read)
        while True:
            if time.monotonic() > deadline:
                raise TimeoutError("Document read timed out")
            chunk = read_chunk(65_536)
            if not chunk:
                break
            if count < 5:
                prefix += chunk[:5 - count]
            count += len(chunk)
            if count > MAX_DOCUMENT_BYTES:
                raise ValueError("Document exceeds size limit")
            tail = (tail + chunk)[-2048:]
            digest.update(chunk)
        if (count < 5 or prefix != b"%PDF-" or b"%%EOF" not in tail
                or (length is not None and count != int(length))):
            raise ValueError("Invalid or incomplete PDF")
    return digest.hexdigest()


def load_document_hashes(path: Path) -> dict[str, str]:
    urls = validate_document_urls(json.loads(path.read_text(encoding="utf-8")))
    # Any failure aborts the entire check before writing a new baseline.
    return {url: fetch_document_hash(url) for url in urls}


def fetch_index() -> str:
    request = Request(SOURCE, headers={"User-Agent": "Assurely-Regulatory-Review/1.0",
                                       "Accept": "text/html"})
    deadline = time.monotonic() + 20
    with build_opener(OfficialRedirect()).open(request, timeout=10) as response:
        if response.status != 200 or response.headers.get_content_type() != "text/html":
            raise ValueError("Unexpected index response")
        chunks: list[bytes] = []
        count = 0
        read_chunk = getattr(response, "read1", response.read)
        while True:
            if time.monotonic() > deadline:
                raise TimeoutError("Index read timed out")
            chunk = read_chunk(65_536)
            if not chunk:
                break
            count += len(chunk)
            if count > MAX_BYTES:
                raise ValueError("Index exceeds size limit")
            chunks.append(chunk)
    return b"".join(chunks).decode("utf-8", errors="strict")


def parse_index(html: str) -> dict[str, dict[str, str]]:
    parser = IndexParser()
    parser.feed(html)
    if not parser.items:
        raise ValueError("No identifiable official index entries")
    return {hashlib.sha256(f"{title}\n{url}".encode()).hexdigest(): {"title": title, "url": url}
            for title, url in sorted(parser.items)}


def snapshot_digest(entries: dict[str, dict[str, str]],
                    documents: dict[str, str] | None = None) -> str:
    payload: Any = {"entries": entries, "documents": documents} if documents else entries
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


def atomic_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent,
                                         delete=False) as handle:
            temporary = Path(handle.name)
            json.dump(value, handle, indent=2, sort_keys=True)
            handle.write("\n")
        os.replace(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def validate_baseline(stored: Any) -> tuple[dict[str, dict[str, str]], dict[str, str]]:
    if not isinstance(stored, dict) or stored.get("source") != SOURCE:
        raise ValueError("Invalid baseline; review before replacing it")
    entries = stored.get("entries")
    if not isinstance(entries, dict) or not entries:
        raise ValueError("Invalid baseline; review before replacing it")
    for key, entry in entries.items():
        if (not isinstance(key, str) or not re.fullmatch(r"[a-f0-9]{64}", key)
                or not isinstance(entry, dict) or not isinstance(entry.get("title"), str)
                or not isinstance(entry.get("url"), str)):
            raise ValueError("Invalid baseline; review before replacing it")
        url = urlsplit(entry["url"])
        if (url.scheme != "https" or url.netloc != "irdai.gov.in"
                or not url.path.startswith("/documents/")
                or hashlib.sha256(f"{entry['title']}\n{entry['url']}".encode()).hexdigest() != key):
            raise ValueError("Invalid baseline; review before replacing it")
    documents = stored.get("documents", {})
    validate_document_hashes(documents)
    return stored["entries"], documents


def validate_document_hashes(documents: Any) -> None:
    if not isinstance(documents, dict):
        raise ValueError("Invalid document hashes")
    validate_document_urls(list(documents))
    if any(not isinstance(value, str) or not re.fullmatch(r"[a-f0-9]{64}", value)
           for value in documents.values()):
        raise ValueError("Invalid document hashes")


def record_check(directory: Path, html: str, checked_at: str,
                 acknowledge_digest: str | None = None,
                 documents: dict[str, str] | None = None) -> dict[str, Any]:
    entries = parse_index(html)
    baseline = directory / "baseline.json"
    previous: dict[str, dict[str, str]] | None = None
    previous_documents: dict[str, str] = {}
    if baseline.exists():
        stored = json.loads(baseline.read_text(encoding="utf-8"))
        previous, previous_documents = validate_baseline(stored)
    if documents is None and previous_documents:
        raise ValueError("Document monitoring configuration is required for this baseline")
    documents = documents or {}
    validate_document_hashes(documents)
    added = sorted(set(entries) - set(previous or {}))
    removed = sorted(set(previous or {}) - set(entries))
    document_added = sorted(set(documents) - set(previous_documents))
    document_removed = sorted(set(previous_documents) - set(documents))
    document_changed = sorted(url for url in set(documents) & set(previous_documents)
                              if documents[url] != previous_documents[url])
    if previous is None:
        status = "baseline_required"
    elif added or removed or document_added or document_removed or document_changed:
        status = "review_required"
    else:
        status = "unchanged"
    report = {"source": SOURCE, "checked_at": checked_at, "status": status,
              "added": [entries[key] for key in added],
              "removed": [previous[key] for key in removed] if previous else [],
              "documents_added": [{"url": url, "sha256": documents[url]} for url in document_added],
              "documents_removed": [{"url": url, "sha256": previous_documents[url]}
                                    for url in document_removed],
              "documents_changed": [{"url": url, "previous_sha256": previous_documents[url],
                                     "sha256": documents[url]} for url in document_changed],
              "entry_count": len(entries), "snapshot_digest": snapshot_digest(entries, documents),
              "legal_status": "unverified"}
    if acknowledge_digest is not None:
        if acknowledge_digest != report["snapshot_digest"]:
            raise ValueError("Acknowledged digest does not match the current index")
        atomic_json(baseline, {"source": SOURCE, "entries": entries, "documents": documents})
        report["status"] = "acknowledged"
    # An absent or evicted baseline must never silently become trusted.
    atomic_json(directory / "report.json", report)
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state-dir", type=Path, required=True)
    parser.add_argument("--acknowledge-digest", help="Record a manually reviewed index digest")
    parser.add_argument("--documents", type=Path, help="JSON array of reviewed official PDF URLs")
    args = parser.parse_args()
    checked = datetime.now(UTC).isoformat()
    try:
        documents = load_document_hashes(args.documents) if args.documents else None
        report = record_check(
            args.state_dir, fetch_index(), checked, args.acknowledge_digest, documents
        )
    except (OSError, ValueError, HTTPException) as error:
        report = {"source": SOURCE, "checked_at": checked, "status": "unavailable",
                  "error_type": type(error).__name__, "legal_status": "unverified"}
        atomic_json(args.state_dir / "report.json", report)
    print(json.dumps(report, sort_keys=True))
    if report["status"] == "unavailable":
        return 2
    return 1 if report["status"] in {"baseline_required", "review_required"} else 0


if __name__ == "__main__":
    raise SystemExit(main())
