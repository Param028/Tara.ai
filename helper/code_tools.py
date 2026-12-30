"""Safe project coding & approval-gated runner for Tara Phase 6.

Policy (Spec §5 & §7):
- Writes project files inside D:\\TaraData\\workspace\\projects\\<project>.
- Running code ALWAYS requires explicit boss confirmation (confirmed=True).
- Strictly shell=False with validated Python/Node executables and 30s timeout.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import threading
from pathlib import Path
from typing import Any, Callable

from files_tools import get_workspace_dir

PROJECT_NAME_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
MAX_OUTPUT_CHARS = 8000


def _resolve_project_file(project: str, rel_path: str) -> tuple[Path | None, Path | None, str | None]:
    proj = project.strip()
    if not PROJECT_NAME_RE.match(proj):
        return None, None, "Project name may only contain letters, numbers, '.', '_', or '-'."
    cleaned_rel = rel_path.strip().replace("\\", "/").lstrip("/")
    if not cleaned_rel:
        return None, None, "File path inside project cannot be empty."

    proj_root = (get_workspace_dir() / "projects" / proj).resolve()
    proj_root.mkdir(parents=True, exist_ok=True)
    target = (proj_root / cleaned_rel).resolve()
    if target != proj_root and not str(target).startswith(str(proj_root) + os.sep):
        return None, None, "Project file path must stay inside the project folder."
    return proj_root, target, None


def write_project_file(
    project: str,
    rel_path: str,
    content: str,
    confirmed: bool = False,
) -> dict[str, Any]:
    _root, target, err = _resolve_project_file(project, rel_path)
    if err or not target:
        return {"ok": False, "error": err or "Invalid project path."}

    if target.exists() and not confirmed:
        return {
            "ok": False,
            "requiresConfirm": True,
            "confirmTool": "overwrite_file",
            "target": str(target),
            "source": "Safety policy · Overwrite requires approval",
            "error": f"Project file already exists at {target}. Confirm before overwriting.",
        }

    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        encoded = content.encode("utf-8")
        target.write_bytes(encoded)
        verified = target.exists() and target.stat().st_size == len(encoded)
        return {
            "ok": verified,
            "verified": verified,
            "path": str(target),
            "sizeBytes": len(encoded),
            "detail": f"Wrote {target} ({len(encoded)} bytes).",
            "error": None if verified else f"Verification failed for {target}.",
        }
    except Exception as exc:
        return {"ok": False, "error": f"Failed to write project file: {exc}"}


def run_project_code(
    project: str,
    entry_file: str,
    confirmed: bool,
    register_proc: Callable[[subprocess.Popen[str] | None], None],
    cancel_event: threading.Event,
    timeout_sec: int = 30,
) -> dict[str, Any]:
    proj_root, target, err = _resolve_project_file(project, entry_file)
    if err or not target or not proj_root:
        return {"ok": False, "error": err or "Invalid project path."}
    if not target.exists() or not target.is_file():
        return {"ok": False, "error": f"Entry file not found: {target}"}

    ext = target.suffix.lower()
    if ext == ".py":
        if getattr(sys, "frozen", False):
            py_bin = shutil.which("python") or shutil.which("py") or shutil.which("python3")
            if not py_bin:
                return {
                    "ok": False,
                    "error": "Running external .py project scripts from the packaged app requires Python installed on PATH.",
                }
            args = [py_bin, str(target)]
        else:
            args = [sys.executable, str(target)]
    elif ext in {".js", ".mjs", ".cjs"}:
        node_bin = shutil.which("node")
        if not node_bin:
            return {"ok": False, "error": "Node.js is not installed on PATH."}
        args = [node_bin, str(target)]
    else:
        return {"ok": False, "error": f"Unsupported runner extension: {ext}. Allowed: .py, .js."}

    if not confirmed:
        return {
            "ok": False,
            "requiresConfirm": True,
            "confirmTool": "run_code",
            "target": str(target),
            "source": f"Code runner · cwd={proj_root} · timeout={timeout_sec}s · shell=False",
            "error": f"Confirm running {target.name} inside project '{project}'.",
        }

    try:
        proc = subprocess.Popen(
            args,
            cwd=str(proj_root),
            shell=False,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        register_proc(proc)
        try:
            stdout, stderr = proc.communicate(timeout=timeout_sec)
            cancelled = cancel_event.is_set()
            if cancelled:
                return {"ok": False, "cancelled": True, "error": f"Execution of {target.name} cancelled by Stop."}
            out_s = (stdout or "")[:MAX_OUTPUT_CHARS]
            err_s = (stderr or "")[:MAX_OUTPUT_CHARS]
            return {
                "ok": proc.returncode == 0,
                "verified": True,
                "exitCode": proc.returncode,
                "stdout": out_s,
                "stderr": err_s,
                "path": str(target),
                "detail": f"Ran {target.name} (exit code {proc.returncode}).",
                "error": None if proc.returncode == 0 else (err_s.strip() or f"Exited with code {proc.returncode}."),
            }
        except subprocess.TimeoutExpired:
            proc.kill()
            out, err_out = proc.communicate()
            return {
                "ok": False,
                "error": f"Execution timed out after {timeout_sec}s.",
                "stdout": (out or "")[:MAX_OUTPUT_CHARS],
                "stderr": (err_out or "")[:MAX_OUTPUT_CHARS],
            }
        finally:
            register_proc(None)
    except Exception as exc:
        return {"ok": False, "error": f"Failed to execute {target.name}: {exc}"}
