"""Run source-wide syntax, lint and application type checks without service calls.

From the repository root: backend/venv/Scripts/python.exe backend/tools/check_backend.py
Linux/CI: python backend/tools/check_backend.py
"""
from __future__ import annotations

import ast
import os
import subprocess
import sys
import tokenize
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent
VENV_PYTHON = BACKEND / "venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
EXCLUDED_DIRS = {
    "venv", ".venv", ".local", ".private", "data", "__pycache__",
    ".mypy_cache", ".pytest_cache", ".ruff_cache", "build", "dist",
}


def main() -> int:
    interpreter = str(VENV_PYTHON) if VENV_PYTHON.exists() else sys.executable
    source_dirs = tuple(
        path.name for path in sorted(BACKEND.iterdir())
        if path.is_dir() and path.name not in EXCLUDED_DIRS
        and not path.name.endswith(".egg-info")
        and not (path / "pyvenv.cfg").exists()
    )
    files = sorted(
        path for directory in source_dirs
        for path in (BACKEND / directory).rglob("*")
        if path.suffix in {".py", ".pyi"} and "__pycache__" not in path.parts
    )
    files += sorted(BACKEND.glob("*.py"))
    failed = False
    for path in files:
        try:
            with tokenize.open(path) as handle:
                source = handle.read()
            ast.parse(source, filename=str(path), feature_version=(3, 11))
            compile(source, str(path), "exec", dont_inherit=True)
        except (SyntaxError, UnicodeError, ValueError) as exc:
            print(f"Syntax check failed: {path.relative_to(ROOT)}: {exc}", flush=True)
            failed = True
    print(f"Syntax: {len(files)} backend Python files checked.", flush=True)
    commands = (
        [interpreter, "-m", "ruff", "check", *source_dirs],
        [interpreter, "-m", "pyright", "--project", str(ROOT / "pyrightconfig.json")],
    )
    for command in commands:
        print(f"Running {' '.join(command[2:])}", flush=True)
        result = subprocess.run(command, cwd=BACKEND, check=False)
        failed = result.returncode != 0 or failed
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
