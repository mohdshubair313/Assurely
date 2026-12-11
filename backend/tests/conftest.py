"""Shared pytest setup.

Unit tests must not depend on the production restricted-logging path
(``/var/log/insuranceai/private``): creating it requires root-owned
filesystem access, which ordinary CI/local users do not have, and several
app-lifespan tests instantiate ``LoggingBoundary`` against it. Point the
setting at a per-process temporary directory unless the caller already
configured ``EXCEPTION_LOG_DIR`` explicitly. Production defaults in
``app.core.config`` are unchanged.
"""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

if "EXCEPTION_LOG_DIR" not in os.environ:
    os.environ["EXCEPTION_LOG_DIR"] = str(
        Path(tempfile.mkdtemp(prefix="assurely-test-private-logs-")).resolve()
    )
