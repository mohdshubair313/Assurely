from __future__ import annotations

import io
import multiprocessing
import re
from typing import Any, cast

from pypdf import PdfReader

from app.policy_assistant.contracts import MAX_PDF_BYTES
from app.rag.ingestion_screening import (
    check_encoded_blobs,
    check_hidden_text_and_comments,
    check_instruction_text,
    check_pdf_active_content,
)


def extract_pdf(content: bytes) -> dict[str, Any]:
    if len(content) > MAX_PDF_BYTES or not content.startswith(b"%PDF-"):
        return {"state": "failed", "failure": "invalid_pdf", "pages": []}
    try:
        if check_pdf_active_content(content):
            return {"state": "failed", "failure": "active_content", "pages": []}
        reader = PdfReader(io.BytesIO(content), strict=True)
        if reader.is_encrypted:
            return {"state": "failed", "failure": "password_protected", "pages": []}
        if not 1 <= len(reader.pages) <= 100:
            return {"state": "failed", "failure": "page_limit", "pages": []}
        pages: list[str] = []
        total = 0
        for page in reader.pages:
            text = page.extract_text() or ""
            total += len(text)
            if total > 200_000:
                return {"state": "failed", "failure": "text_limit", "pages": []}
            if (
                check_instruction_text(text)
                or check_hidden_text_and_comments(text)
                or check_encoded_blobs(text)
            ):
                return {"state": "failed", "failure": "screening_review", "pages": []}
            pages.append(text)
        if not any(len(text.strip()) >= 20 for text in pages):
            return {"state": "failed", "failure": "unreadable", "pages": []}
        return {"state": "ready", "failure": None, "pages": pages}
    except Exception:
        return {"state": "failed", "failure": "unreadable", "pages": []}


def _worker(content: bytes, sender: Any) -> None:
    try:
        sender.send(extract_pdf(content))
    finally:
        sender.close()


def process_pdf(content: bytes) -> dict[str, Any]:
    context = multiprocessing.get_context("spawn")
    receiver, sender = context.Pipe(duplex=False)
    worker = context.Process(target=_worker, args=(content, sender), daemon=True)
    worker.start()
    sender.close()
    try:
        if receiver.poll(15):
            payload: Any = receiver.recv()
            if isinstance(payload, dict):
                return cast(dict[str, Any], payload)
            return {"state": "failed", "failure": "processing_failed", "pages": []}
        return {"state": "failed", "failure": "processing_timeout", "pages": []}
    except (EOFError, OSError):
        return {"state": "failed", "failure": "processing_failed", "pages": []}
    finally:
        receiver.close()
        if worker.is_alive():
            worker.terminate()
        worker.join(timeout=2)
        worker.close()


def candidates(document_id: str, pages: list[str]) -> dict[str, Any]:
    waits: list[dict[str, Any]] = []
    facts: list[dict[str, Any]] = []
    for page_number, page in enumerate(pages, 1):
        for line in page.splitlines():
            reference = {
                "document_id": document_id,
                "pdf_page": page_number,
                "clause": "Extracted candidate",
                "quote": line.strip()[:4000],
            }
            match = re.search(
                r"(?:PED|pre-existing (?:disease|condition)) waiting period\s*:\s*"
                r"(\d{1,3})\s*(calendar months|months|days)\b",
                line,
                re.IGNORECASE,
            )
            if match:
                unit = "days" if match[2].lower() == "days" else "calendar_months"
                period = {"kind": "waiting_period", "count": int(match[1]), "unit": unit}
                waits.append({"benefit": "PED", "period": period, "references": [reference]})
                facts.append(
                    {"name": "base_ped_wait", "value": f"{match[1]} {unit}", "reference": reference}
                )
            for name, pattern in (
                ("copay_basis_points", r"Co-payment\s*:\s*(\d{1,3})\s*(?:%|percent)"),
                ("sum_insured_paise", r"Sum insured\s*:\s*INR\s*(\d+(?:\.\d{1,2})?)"),
                ("room_cap_paise", r"Room limit\s*:\s*INR\s*(\d+(?:\.\d{1,2})?)"),
            ):
                found = re.search(pattern, line, re.IGNORECASE)
                if found:
                    from decimal import Decimal

                    value = str(int(Decimal(found[1]) * 100))
                    facts.append({"name": name, "value": value, "reference": reference})
    return {
        "waits": waits,
        "document_facts": facts,
        "notice": "Extraction candidates require independent source review.",
    }


FAILURES = {
    "invalid_pdf": "Choose a PDF no larger than 4 MiB.",
    "active_content": "Upload a PDF without scripts, actions or embedded files.",
    "password_protected": "Upload an unlocked copy of the PDF.",
    "page_limit": "Split the document into PDFs of at most 100 pages.",
    "text_limit": "Split this document into smaller PDFs.",
    "unreadable": "Upload a searchable PDF or an OCR-processed copy with readable text.",
    "screening_review": "This file did not pass ingestion screening. Provide a clean source copy.",
    "processing_timeout": "Processing timed out. Retry or upload a smaller searchable PDF.",
    "processing_failed": "Processing could not be completed. Retry this file.",
}
