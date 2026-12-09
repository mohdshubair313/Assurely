"""Type surface used from the Cloudflare-provided runtime, not a local runtime shim.

The native Railway service does not import this entrypoint. Keep these signatures
aligned with the DurableObject/Response subset used by app.ops.workers_pdf.
"""
from collections.abc import Mapping

class DurableObject: ...

class Response:
    def __init__(
        self, body: object = None, *, status: int = 200,
        headers: Mapping[str, str] | None = None,
    ) -> None: ...
    @staticmethod
    def json(data: object, *, status: int = 200) -> Response: ...
