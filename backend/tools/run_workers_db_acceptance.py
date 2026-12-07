"""Pass private configuration to an isolated local Worker without argv/log leakage.

No real documents are used. This is a read-only synthetic database acceptance
probe, not application configuration, data migration or a cloud deployment.
"""
from __future__ import annotations

import json
import secrets
import subprocess
import urllib.error
import urllib.request
from pathlib import Path

from tools.verify_workers_postgres import private_config

CONTAINER = "assurely-workers-portable-fixed-20261206"


def main() -> int:
    uri, ca = private_config(Path(".env"))
    if not ca:
        ca = Path(".private/aiven-ca.pem").read_text(encoding="utf-8")
    token = secrets.token_hex(32)
    variables = {"DATABASE_URL": uri, "DATABASE_CA_PEM": ca, "DB_ACCEPTANCE_TOKEN": token}
    # JSON string syntax is accepted by dotenv for quotes/newlines. No real env
    # file is copied or overwritten; only the isolated container receives this.
    body = "\n".join(key + "=" + json.dumps(value) for key, value in variables.items()) + "\n"
    completed = subprocess.run(
        ["docker", "exec", "-i", CONTAINER, "python", "-c",
         "import os,sys; from pathlib import Path; p=Path('/probe/.dev.vars'); "
         "p.write_text(sys.stdin.read()); os.chmod(p,0o600)"],
        input=body, text=True, capture_output=True, check=False,
    )
    if completed.returncode:
        print('{"accepted":false,"error_type":"LocalRuntimeConfigurationError"}')
        return 1
    # Restarting the local runtime loads new .dev.vars bindings. The caller starts
    # the runtime before invoking this script with --request separately below.
    Path("../deploy/cloudflare-workers-probe/.tooling/db-probe-token").write_text(token)
    print('{"private_local_bindings_prepared":true,"cloud_configuration_changed":false}')
    return 0


def request() -> int:
    token = Path("../deploy/cloudflare-workers-probe/.tooling/db-probe-token").read_text()
    probe = urllib.request.Request("http://127.0.0.1:8791/acceptance/database", data=b"",
                                   headers={"Authorization": "Bearer " + token})
    try:
        with urllib.request.urlopen(probe, timeout=30) as response:
            result = json.load(response)
    except urllib.error.HTTPError as exc:
        if exc.code == 403:
            result = {"accepted": False, "error_type": "LocalBindingAuthenticationUnavailable"}
        else:
            try:
                result = json.load(exc)
            except ValueError:
                result = {"accepted": False, "error_type": "LocalRuntimeResponseError"}
    print(json.dumps(result))
    return 0 if all(result.get(key) is True for key in (
        "connected", "verified_tls", "transaction_advisory_lock", "rolled_back",
    )) else 1


if __name__ == "__main__":
    import sys

    try:
        raise SystemExit(request() if "--request" in sys.argv else main())
    except Exception as exc:
        print(json.dumps({"accepted": False, "error_type": type(exc).__name__}))
        raise SystemExit(1) from None
