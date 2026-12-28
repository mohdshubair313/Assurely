"""Check archived source integrity and extraction plans without approving policy terms."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
from pathlib import Path
from typing import Any

from pypdf import PdfReader

if __package__:
    from .collect_policy_evidence import collect
else:
    from collect_policy_evidence import collect


def audit(archive: Path, plans: Path) -> dict[str, Any]:
    manifest = json.loads((archive / "source-manifest.json").read_text(encoding="utf-8"))
    sources: list[dict[str, Any]] = manifest["sources"]
    indexed: dict[tuple[str, str], Path] = {}
    checks: list[dict[str, Any]] = []
    for source in sources:
        filename = source["file"]
        if not re.fullmatch(r"[a-z0-9_-]+\.pdf", filename):
            raise ValueError("Invalid archive filename")
        key = (source["product"], source["source_id"])
        if key in indexed:
            raise ValueError("Duplicate archived source")
        path = archive / filename
        with path.open("rb") as stream:
            content = stream.read(20 * 1024 * 1024 + 1)
        valid = (
            len(content) <= 20 * 1024 * 1024
            and content.startswith(b"%PDF-")
            and hashlib.sha256(content).hexdigest() == source["sha256"]
        )
        page_count: int | None = None
        if valid:
            try:
                reader = PdfReader(io.BytesIO(content))
                if not reader.is_encrypted or reader.decrypt(""):
                    page_count = len(reader.pages)
            except Exception:
                pass
        pages_match = page_count is not None and page_count == source.get("page_count")
        checks.append({"product": key[0], "source": key[1], "archive_hash_matches": valid,
                       "page_count_matches": pages_match,
                       "matches_previous_archive": source.get("matches_archive")})
        if valid and pages_match:
            indexed[key] = path

    results: list[dict[str, Any]] = []
    for plan_path in sorted(plans.glob("*.json")):
        plan = json.loads(plan_path.read_text(encoding="utf-8"))
        if not isinstance(plan, dict) or "sections" not in plan or "sources" not in plan:
            continue  # Source inventories are not extraction plans.
        product = plan_path.stem
        try:
            if any((product, source["id"]) not in indexed for source in plan["sources"]):
                raise ValueError("Archived source missing or failed integrity checks")
            files = {source["id"]: indexed[(product, source["id"])] for source in plan["sources"]}
            sections = collect(plan, files)
            results.append({"plan": product, "extraction": "passed", "sections": len(sections),
                            "page_fragments": sum(len(s["fragments"]) for s in sections)})
        except (KeyError, ValueError, OSError) as exc:
            results.append({"plan": product, "extraction": "blocked", "reason": str(exc)})
    if not checks or not results:
        raise ValueError("Expected archived sources and extraction plans")
    return {"archive_checks": checks, "plan_checks": results, "production_approved": False,
            "limitations": ["Integrity and text boundaries only. Independent review of wording, "
                            "policy schedules and applicability is still required."]}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--plans", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    result = audit(args.archive, args.plans)
    with args.output.open("x", encoding="utf-8") as stream:
        json.dump(result, stream, indent=2)
        stream.write("\n")
    print(json.dumps({"sources": len(result["archive_checks"]), "plans": result["plan_checks"],
                      "production_approved": False}))
    if any(not row["archive_hash_matches"] or not row["page_count_matches"]
           for row in result["archive_checks"]) or any(
        row["extraction"] != "passed" for row in result["plan_checks"]
    ):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
