"""Private Python Durable Object for the original PDF parser, in the same script.

No PDF is stored, logged or sent to a conversion/model provider. Each invocation
uses a fresh object. The object runtime, rather than a Python subprocess, supplies
the isolation and hard CPU/memory limit. The API independently bounds response wait.
"""
# Cloudflare injects this module; local analysis uses backend/typings/workers.
from typing import Any

from workers import DurableObject, Response  # pyright: ignore[reportMissingModuleSource]

from app.policy_assistant.contracts import MAX_PDF_BYTES
from app.policy_assistant.documents import extract_pdf


class PDFParser(DurableObject):
    async def fetch(self, request: Any) -> Response:
        if request.method != "POST":
            return Response(None, status=405)
        reader = request.body.getReader() if request.body is not None else None
        if reader is None:
            return Response.json({"state": "failed", "failure": "invalid_pdf", "pages": []})
        content = bytearray()
        try:
            while True:
                chunk = await reader.read()
                if chunk.done:
                    break
                if len(content) + chunk.value.byteLength > MAX_PDF_BYTES:
                    return Response.json({"state": "failed", "failure": "invalid_pdf", "pages": []})
                content.extend(chunk.value.to_py())
        finally:
            await reader.cancel()
        return Response.json(extract_pdf(bytes(content)))
