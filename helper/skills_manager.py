"""Isolated skill authoring, AST safety scanning, temp-folder testing, and approval-gated install.

Policy (Spec §5):
- Tara may write a new skill, test it in an isolated temp folder, show the boss the code,
  and add it to active skills ONLY after explicit approval (confirmed=True).
- Refuses to approve any skill whose isolated test failed or whose source hash changed.
- Running an installed skill always executes with shell=False in a fresh temp working dir.
"""

from __future__ import annotations

import ast
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

SKILL_NAME_RE = re.compile(r"^[a-z][a-z0-9_]{1,40}$")
MAX_SOURCE_CHARS = 32000
MAX_OUTPUT_CHARS = 8000

BLOCKED_IMPORTS = {
    "ctypes",
    "winreg",
    "subprocess",
    "shutil",
    "socket",
    "urllib",
    "http",
    "ftplib",
    "smtplib",
    "telnetlib",
    "multiprocessing",
    "pty",
    "commands",
    "popen2",
}

BLOCKED_CALLS = {
    "eval",
    "exec",
    "compile",
    "__import__",
}

BLOCKED_ATTR_CALLS = {
    ("os", "system"),
    ("os", "popen"),
    ("os", "remove"),
    ("os", "unlink"),
    ("os", "rmdir"),
    ("os", "execv"),
    ("os", "execl"),
    ("os", "spawnl"),
    ("os", "spawnv"),
    ("shutil", "rmtree"),
}


def scan_skill_code(code: str, label: str = "skill.py") -> list[str]:
    """Static AST safety scan blocking dangerous imports and dynamic execution primitives."""
    if not code.strip():
        return [f"{label}: source code cannot be empty."]
    if len(code) > MAX_SOURCE_CHARS:
        return [f"{label}: source code exceeds {MAX_SOURCE_CHARS} characters."]

    try:
        tree = ast.parse(code, filename=label)
    except SyntaxError as exc:
        return [f"{label}: syntax error on line {exc.lineno}: {exc.msg}"]

    issues: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root_mod = alias.name.split(".")[0]
                if root_mod in BLOCKED_IMPORTS:
                    issues.append(f"{label}: blocked import '{root_mod}' (line {node.lineno}).")
        elif isinstance(node, ast.ImportFrom):
            root_mod = (node.module or "").split(".")[0]
            if root_mod in BLOCKED_IMPORTS:
                issues.append(f"{label}: blocked import from '{root_mod}' (line {node.lineno}).")
        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id in BLOCKED_CALLS:
                issues.append(f"{label}: blocked call '{node.func.id}()' (line {node.lineno}).")
            elif isinstance(node.func, ast.Attribute) and isinstance(node.func.value, ast.Name):
                pair = (node.func.value.id, node.func.attr)
                if pair in BLOCKED_ATTR_CALLS:
                    issues.append(
                        f"{label}: blocked call '{pair[0]}.{pair[1]}()' (line {node.lineno})."
                    )
    return issues


def _sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _resolve_python_bin() -> tuple[str | None, str | None]:
    if not getattr(sys, "frozen", False):
        return sys.executable, None
    found = shutil.which("python") or shutil.which("py") or shutil.which("python3")
    if found:
        return found, None
    return (
        None,
        "Testing/running custom Python skills from the packaged .exe requires Python installed on PATH.",
    )


class SkillsManager:
    def __init__(self, data_dir: Path) -> None:
        self.data_dir = data_dir
        self.staging_dir = data_dir / "skills_staging"
        self.installed_dir = data_dir / "skills"
        self.staging_dir.mkdir(parents=True, exist_ok=True)
        self.installed_dir.mkdir(parents=True, exist_ok=True)

    def _validate_name(self, name: str) -> tuple[str | None, str | None]:
        cleaned = name.strip().lower()
        if not SKILL_NAME_RE.match(cleaned):
            return None, "Skill name must start with a letter and use only lowercase letters, digits, and '_' (2–41 chars)."
        return cleaned, None

    def stage_skill(
        self,
        name: str,
        description: str,
        code: str,
        test_code: str,
        timeout_sec: int = 15,
    ) -> dict[str, Any]:
        safe_name, name_err = self._validate_name(name)
        if name_err or not safe_name:
            return {"ok": False, "error": name_err or "Invalid skill name."}
        desc = description.strip() or f"Custom skill: {safe_name}"

        issues = scan_skill_code(code, "skill.py") + scan_skill_code(test_code, "test_skill.py")
        if issues:
            return {
                "ok": False,
                "error": "Static safety scan rejected skill code.",
                "issues": issues,
            }

        py_bin, py_err = _resolve_python_bin()
        if py_err or not py_bin:
            return {"ok": False, "error": py_err or "Python interpreter not found."}

        # Test strictly inside an isolated temporary directory first
        safe_timeout = max(2, min(30, int(timeout_sec)))
        with tempfile.TemporaryDirectory(prefix=f"tara_skill_{safe_name}_") as tmp:
            tmp_path = Path(tmp)
            (tmp_path / "skill.py").write_text(code, encoding="utf-8")
            (tmp_path / "test_skill.py").write_text(test_code, encoding="utf-8")

            env = {
                "PATH": "",
                "PYTHONIOENCODING": "utf-8",
                "PYTHONDONTWRITEBYTECODE": "1",
                "PYTHONPATH": str(tmp_path),
            }
            try:
                proc = subprocess.run(
                    [py_bin, str(tmp_path / "test_skill.py")],
                    cwd=str(tmp_path),
                    shell=False,
                    capture_output=True,
                    text=True,
                    timeout=safe_timeout,
                    env=env,
                )
                exit_code = proc.returncode
                stdout = (proc.stdout or "")[:MAX_OUTPUT_CHARS]
                stderr = (proc.stderr or "")[:MAX_OUTPUT_CHARS]
                test_passed = exit_code == 0
            except subprocess.TimeoutExpired:
                exit_code = -1
                stdout = ""
                stderr = f"Isolated test timed out after {safe_timeout}s."
                test_passed = False

        code_hash = _sha256_text(code)
        ts = datetime.now(timezone.utc).isoformat()
        target_dir = self.staging_dir / safe_name
        if target_dir.exists():
            shutil.rmtree(target_dir)
        target_dir.mkdir(parents=True, exist_ok=True)
        (target_dir / "skill.py").write_text(code, encoding="utf-8")
        (target_dir / "test_skill.py").write_text(test_code, encoding="utf-8")

        meta = {
            "name": safe_name,
            "description": desc,
            "status": "staged",
            "createdAt": ts,
            "codeSha256": code_hash,
            "testPassed": test_passed,
            "testExitCode": exit_code,
            "testStdout": stdout,
            "testStderr": stderr,
        }
        (target_dir / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

        return {
            "ok": True,
            "skill": {**meta, "code": code, "testCode": test_code},
            "detail": (
                f"Skill '{safe_name}' passed isolated temp test and is staged for review."
                if test_passed
                else f"Skill '{safe_name}' staged, but isolated test FAILED (exit {exit_code}). Fix before approving."
            ),
        }

    def _read_folder(self, folder: Path) -> dict[str, Any] | None:
        meta_file = folder / "meta.json"
        code_file = folder / "skill.py"
        test_file = folder / "test_skill.py"
        if not meta_file.exists() or not code_file.exists():
            return None
        try:
            meta = json.loads(meta_file.read_text(encoding="utf-8"))
            meta["code"] = code_file.read_text(encoding="utf-8")
            meta["testCode"] = test_file.read_text(encoding="utf-8") if test_file.exists() else ""
            return meta
        except Exception:
            return None

    def list_skills(self) -> dict[str, Any]:
        staged: list[dict[str, Any]] = []
        installed: list[dict[str, Any]] = []
        for entry in sorted(self.staging_dir.iterdir()):
            if entry.is_dir():
                item = self._read_folder(entry)
                if item:
                    staged.append(item)
        for entry in sorted(self.installed_dir.iterdir()):
            if entry.is_dir():
                item = self._read_folder(entry)
                if item:
                    installed.append(item)
        return {"ok": True, "staged": staged, "installed": installed}

    def approve_skill(self, name: str, confirmed: bool = False) -> dict[str, Any]:
        safe_name, err = self._validate_name(name)
        if err or not safe_name:
            return {"ok": False, "error": err or "Invalid skill name."}

        stage_folder = self.staging_dir / safe_name
        item = self._read_folder(stage_folder)
        if not item:
            return {"ok": False, "error": f"Staged skill not found: {safe_name}"}

        if not item.get("testPassed"):
            return {
                "ok": False,
                "error": f"Cannot approve '{safe_name}' because its isolated temp test did not pass.",
            }

        actual_hash = _sha256_text(str(item.get("code", "")))
        if actual_hash != item.get("codeSha256"):
            return {
                "ok": False,
                "error": f"Integrity check failed for '{safe_name}': source changed after testing. Re-stage and re-test.",
            }

        if not confirmed:
            preview = str(item.get("code", ""))[:1000]
            return {
                "ok": False,
                "requiresConfirm": True,
                "confirmTool": "approve_skill",
                "target": safe_name,
                "source": f"Isolated test PASSED · sha256={actual_hash[:12]}",
                "error": f"{item.get('description', '')}\n\nCode preview:\n{preview}",
                "skill": item,
            }

        dest_folder = self.installed_dir / safe_name
        if dest_folder.exists():
            shutil.rmtree(dest_folder)
        shutil.copytree(stage_folder, dest_folder)

        meta_file = dest_folder / "meta.json"
        meta = json.loads(meta_file.read_text(encoding="utf-8"))
        meta["status"] = "installed"
        meta["approvedAt"] = datetime.now(timezone.utc).isoformat()
        meta_file.write_text(json.dumps(meta, indent=2), encoding="utf-8")

        shutil.rmtree(stage_folder)

        return {
            "ok": True,
            "verified": (dest_folder / "skill.py").exists(),
            "path": str(dest_folder / "skill.py"),
            "skill": {**meta, "code": item["code"], "testCode": item.get("testCode", "")},
            "detail": f"Approved and installed skill '{safe_name}' to {dest_folder}.",
        }

    def delete_skill(self, name: str) -> dict[str, Any]:
        safe_name, err = self._validate_name(name)
        if err or not safe_name:
            return {"ok": False, "error": err or "Invalid skill name."}

        removed: list[str] = []
        for base in (self.staging_dir, self.installed_dir):
            folder = base / safe_name
            if folder.exists():
                shutil.rmtree(folder)
                removed.append(str(folder))
        if not removed:
            return {"ok": False, "error": f"Skill not found: {safe_name}"}
        return {"ok": True, "deleted": safe_name, "detail": f"Removed skill '{safe_name}'."}

    def run_skill(
        self,
        name: str,
        payload: dict[str, Any] | None,
        confirmed: bool,
        register_proc: Callable[[subprocess.Popen[str] | None], None],
        cancel_event: threading.Event,
        timeout_sec: int = 20,
    ) -> dict[str, Any]:
        safe_name, err = self._validate_name(name)
        if err or not safe_name:
            return {"ok": False, "error": err or "Invalid skill name."}

        skill_folder = self.installed_dir / safe_name
        item = self._read_folder(skill_folder)
        if not item:
            return {"ok": False, "error": f"Installed skill not found: {safe_name}. Approve it first."}

        if not confirmed:
            return {
                "ok": False,
                "requiresConfirm": True,
                "confirmTool": "run_skill",
                "target": safe_name,
                "source": f"Approved skill · shell=False · timeout={timeout_sec}s",
                "error": f"Confirm running installed skill '{safe_name}' ({item.get('description', '')}).",
            }

        py_bin, py_err = _resolve_python_bin()
        if py_err or not py_bin:
            return {"ok": False, "error": py_err or "Python interpreter not found."}

        skill_file = skill_folder / "skill.py"
        input_json = json.dumps(payload or {}, ensure_ascii=False)
        safe_timeout = max(2, min(60, int(timeout_sec)))

        with tempfile.TemporaryDirectory(prefix=f"tara_run_{safe_name}_") as tmp:
            env = {
                "PATH": "",
                "PYTHONIOENCODING": "utf-8",
                "PYTHONDONTWRITEBYTECODE": "1",
            }
            try:
                proc = subprocess.Popen(
                    [py_bin, str(skill_file)],
                    cwd=tmp,
                    shell=False,
                    stdin=subprocess.PIPE,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    env=env,
                )
                register_proc(proc)
                try:
                    stdout, stderr = proc.communicate(input=input_json, timeout=safe_timeout)
                    if cancel_event.is_set():
                        return {"ok": False, "cancelled": True, "error": f"Skill '{safe_name}' cancelled by Stop."}
                    out_s = (stdout or "")[:MAX_OUTPUT_CHARS]
                    err_s = (stderr or "")[:MAX_OUTPUT_CHARS]
                    return {
                        "ok": proc.returncode == 0,
                        "verified": True,
                        "exitCode": proc.returncode,
                        "stdout": out_s,
                        "stderr": err_s,
                        "detail": f"Ran skill '{safe_name}' (exit code {proc.returncode}).",
                        "error": None if proc.returncode == 0 else (err_s.strip() or f"Exited with code {proc.returncode}."),
                    }
                except subprocess.TimeoutExpired:
                    proc.kill()
                    out, err_out = proc.communicate()
                    return {
                        "ok": False,
                        "error": f"Skill '{safe_name}' timed out after {safe_timeout}s.",
                        "stdout": (out or "")[:MAX_OUTPUT_CHARS],
                        "stderr": (err_out or "")[:MAX_OUTPUT_CHARS],
                    }
                finally:
                    register_proc(None)
            except Exception as exc:
                return {"ok": False, "error": f"Failed to run skill '{safe_name}': {exc}"}
