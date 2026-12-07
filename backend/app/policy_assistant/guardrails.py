from __future__ import annotations

import hashlib
import re
from datetime import date
from typing import Any


def approve_report(report: dict[str, Any], documents: list[Any]) -> bool:
    indexed = {str(document.id): document for document in documents}
    claims = report.get("claims", [])
    if not claims or len(claims) > 100:
        return False
    for claim in claims:
        if re.search(r"\b(?:rank|ranking|best|top)\b", claim["text"], re.IGNORECASE):
            return False
        if not claim["sources"]:
            return False
        for source in claim["sources"]:
            document = indexed.get(source["document_id"])
            if (
                document is None
                or document.state != "ready"
                or str(document.policy_id) != source["policy_id"]
                or hashlib.sha256(document.content).hexdigest() != document.sha256
                or not 1 <= source["pdf_page"] <= len(document.pages)
            ):
                return False
            try:
                verified = date.fromisoformat(source["last_verified"])
                if verified > date.today():
                    return False
            except (ValueError, TypeError):
                return False
            if " ".join(source["quote"].split()) not in " ".join(
                document.pages[source["pdf_page"] - 1].split()
            ) or re.search(r"\b(?:rank|ranking|best|top)\b", source["quote"], re.IGNORECASE):
                return False
    return True
