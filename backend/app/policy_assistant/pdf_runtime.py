"""Select runtime isolation without weakening upload or extraction contracts."""
from __future__ import annotations

import asyncio
from collections.abc import Callable
from typing import Any, cast

from app.core.workers_context import workers_bindings
from app.policy_assistant.contracts import MAX_PDF_BYTES
from app.policy_assistant.documents import FAILURES, process_pdf


async def process_pdf_async(
    content: bytes, *, local_processor: Callable[[bytes], dict[str, Any]] = process_pdf,
) -> dict[str, Any]:
    env = workers_bindings()
    if env is None:
        return await asyncio.to_thread(local_processor, content)
    failed: dict[str, Any] = {"state": "failed", "failure": "processing_failed", "pages": []}
    if len(content) > MAX_PDF_BYTES or not content.startswith(b"%PDF-"):
        return {**failed, "failure": "invalid_pdf"}
    try:
        # No origin URL, bearer token or separately hosted parser is needed.
        # Absence/binding failures never fall back to threads or multiprocessing.
        stub = env.PDF.get(env.PDF.newUniqueId())
        async with asyncio.timeout(15):
            response = await stub.fetch("https://private-parser/", method="POST",
                                        body=content, headers={"Content-Type": "application/pdf"})
            if not response.ok:
                return failed
            raw_result: Any = await response.json()
        if not isinstance(raw_result, dict):
            return failed
        result = cast(dict[str, Any], raw_result)
        if set(result) != {"state", "failure", "pages"}:
            return failed
        if result["state"] == "failed":
            return result if result["failure"] in FAILURES and result["pages"] == [] else failed
        raw_pages: Any = result["pages"]
        if not isinstance(raw_pages, list):
            return failed
        raw_list = cast(list[object], raw_pages)
        pages = [page for page in raw_list if isinstance(page, str)]
        if len(pages) != len(raw_list):
            return failed
        if (
            result["state"] != "ready"
            or result["failure"] is not None
            or not 1 <= len(pages) <= 100
            or sum(map(len, pages)) > 200_000
            or not any(len(page.strip()) >= 20 for page in pages)
        ):
            return failed
        return result
    except TimeoutError:
        return {**failed, "failure": "processing_timeout"}
    except Exception:
        return failed
