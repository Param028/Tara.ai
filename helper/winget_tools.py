"""Winget software search, info, install, and uninstall tools for Tara Phase 4.

Security & Honesty rules:
- Strictly shell=False with validated argument arrays (no command injection).
- Validates package IDs against ^[A-Za-z0-9._+-]{2,128}$.
- Requests D:\\Apps\\<id> on install; honestly reports if the installer ignores it.
- Supports immediate cancellation via active_proc callback for Emergency Stop.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import threading
from pathlib import Path
from typing import Any, Callable

PKG_ID_PATTERN = re.compile(r"^[A-Za-z0-9._+-]{2,128}$")
DEFAULT_APPS_ROOT = Path(r"D:\Apps")


def _winget_available() -> bool:
    return os.name == "nt" and shutil.which("winget") is not None


def _run_cancellable(
    args: list[str],
    timeout_sec: int,
    register_proc: Callable[[subprocess.Popen[str] | None], None],
    cancel_event: threading.Event,
) -> tuple[int, str, str, bool]:
    proc = subprocess.Popen(
        args,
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
        return proc.returncode, stdout or "", stderr or "", cancel_event.is_set()
    except subprocess.TimeoutExpired:
        proc.kill()
        out, err = proc.communicate()
        return -1, out or "", (err or "") + f"\nTimed out after {timeout_sec}s.", cancel_event.is_set()
    finally:
        register_proc(None)


def _parse_winget_table(raw: str) -> list[dict[str, str]]:
    lines = [ln.rstrip() for ln in raw.splitlines() if ln.strip()]
    sep_idx = -1
    for i, ln in enumerate(lines):
        if re.match(r"^-{5,}\s*$", ln.strip()):
            sep_idx = i
            break
    if sep_idx <= 0:
        return []

    header = lines[sep_idx - 1]
    id_pos = header.find("Id")
    ver_pos = header.find("Version")
    src_pos = header.find("Source")
    if id_pos < 0:
        return []

    results: list[dict[str, str]] = []
    for ln in lines[sep_idx + 1 :]:
        if len(ln) <= id_pos:
            continue
        name = ln[:id_pos].strip()
        if ver_pos > id_pos:
            pkg_id = ln[id_pos:ver_pos].strip()
            version = ln[ver_pos:src_pos].strip() if src_pos > ver_pos else ln[ver_pos:].strip()
            source = ln[src_pos:].strip() if src_pos > 0 and len(ln) > src_pos else ""
        else:
            parts = ln[id_pos:].split()
            pkg_id = parts[0] if parts else ""
            version = parts[1] if len(parts) > 1 else ""
            source = parts[-1] if len(parts) > 2 else ""

        if pkg_id and name:
            results.append(
                {
                    "name": name,
                    "id": pkg_id,
                    "version": version,
                    "source": source or "winget",
                }
            )
        if len(results) >= 20:
            break
    return results


def winget_search(
    query: str,
    register_proc: Callable[[subprocess.Popen[str] | None], None],
    cancel_event: threading.Event,
) -> dict[str, Any]:
    if not _winget_available():
        return {"ok": False, "error": "winget is only available on Windows 10/11 with App Installer."}
    cleaned = query.strip()
    if not cleaned or len(cleaned) > 120:
        return {"ok": False, "error": "Invalid search query."}

    code, stdout, stderr, cancelled = _run_cancellable(
        ["winget", "search", "--accept-source-agreements", cleaned],
        timeout_sec=30,
        register_proc=register_proc,
        cancel_event=cancel_event,
    )
    if cancelled:
        return {"ok": False, "cancelled": True, "error": "winget search cancelled by Stop."}

    results = _parse_winget_table(stdout)
    if code != 0 and not results:
        return {"ok": False, "error": (stderr or stdout).strip() or f"winget search exited with code {code}."}

    return {
        "ok": True,
        "verified": True,
        "results": results,
        "count": len(results),
        "detail": f"Found {len(results)} package(s) matching '{cleaned}'.",
    }


def winget_info(
    pkg_id: str,
    register_proc: Callable[[subprocess.Popen[str] | None], None],
    cancel_event: threading.Event,
) -> dict[str, Any]:
    if not _winget_available():
        return {"ok": False, "error": "winget is only available on Windows 10/11."}
    cleaned = pkg_id.strip()
    if not PKG_ID_PATTERN.match(cleaned):
        return {"ok": False, "error": f"Invalid winget package ID: '{cleaned}'."}

    code, stdout, stderr, cancelled = _run_cancellable(
        ["winget", "show", "--id", cleaned, "--exact", "--accept-source-agreements"],
        timeout_sec=25,
        register_proc=register_proc,
        cancel_event=cancel_event,
    )
    if cancelled:
        return {"ok": False, "cancelled": True, "error": "winget show cancelled by Stop."}
    if code != 0:
        return {"ok": False, "error": (stderr or stdout).strip() or f"Package '{cleaned}' not found."}

    name = cleaned
    publisher = "Unknown publisher"
    version = ""
    source = "winget"
    homepage = ""
    installer_url = ""

    for line in stdout.splitlines():
        if line.startswith("Found "):
            m = re.match(r"^Found\s+(.+?)\s+\[", line)
            if m:
                name = m.group(1).strip()
        elif line.startswith("Publisher:"):
            publisher = line.split(":", 1)[1].strip()
        elif line.startswith("Version:"):
            version = line.split(":", 1)[1].strip()
        elif line.startswith("Publisher Url:") or line.startswith("Homepage:"):
            homepage = line.split(":", 1)[1].strip()
        elif line.startswith("Installer Url:"):
            installer_url = line.split(":", 1)[1].strip()
        elif line.startswith("Source:"):
            source = line.split(":", 1)[1].strip()

    return {
        "ok": True,
        "id": cleaned,
        "name": name,
        "publisher": publisher,
        "version": version,
        "source": source,
        "homepage": homepage,
        "installerUrl": installer_url,
        "installLocation": str(DEFAULT_APPS_ROOT / cleaned),
    }


def winget_install(
    pkg_id: str,
    confirmed: bool,
    register_proc: Callable[[subprocess.Popen[str] | None], None],
    cancel_event: threading.Event,
) -> dict[str, Any]:
    if not _winget_available():
        return {"ok": False, "error": "winget is only available on Windows 10/11."}
    cleaned = pkg_id.strip()
    if not PKG_ID_PATTERN.match(cleaned):
        return {"ok": False, "error": f"Invalid winget package ID: '{cleaned}'."}

    if not confirmed:
        info = winget_info(cleaned, register_proc, cancel_event)
        if not info.get("ok"):
            return info
        return {
            "ok": False,
            "requiresConfirm": True,
            "confirmTool": "install_app",
            "package": info,
            "target": f"{info['name']} ({info['id']})",
            "source": f"Publisher: {info['publisher']} · Source: {info['source']} · Version: {info.get('version') or 'latest'}",
            "error": f"Confirm installing {info['name']} from {info['publisher']} (requested path: {info['installLocation']}).",
        }

    target_dir = DEFAULT_APPS_ROOT / cleaned
    try:
        if Path("D:\\").exists():
            target_dir.mkdir(parents=True, exist_ok=True)
    except OSError:
        pass

    args = [
        "winget",
        "install",
        "--id",
        cleaned,
        "--exact",
        "--accept-package-agreements",
        "--accept-source-agreements",
        "--disable-interactivity",
    ]
    if Path("D:\\").exists():
        args.extend(["--location", str(target_dir)])

    code, stdout, stderr, cancelled = _run_cancellable(
        args,
        timeout_sec=300,
        register_proc=register_proc,
        cancel_event=cancel_event,
    )
    if cancelled:
        return {"ok": False, "cancelled": True, "error": f"Installation of {cleaned} cancelled by Stop."}

    combined = (stdout + "\n" + stderr).strip()
    installed_ok = code == 0
    ignored_location = False
    if Path("D:\\").exists() and installed_ok:
        try:
            ignored_location = not any(target_dir.iterdir())
        except OSError:
            ignored_location = True

    location_note = (
        f" Note: installer ignored --location ({target_dir}) and likely installed to its default path."
        if ignored_location
        else ""
    )

    return {
        "ok": installed_ok,
        "verified": installed_ok,
        "id": cleaned,
        "ignoredLocation": ignored_location,
        "detail": f"Installed {cleaned}.{location_note}" if installed_ok else "",
        "error": None if installed_ok else (combined[-500:] or f"winget install exited with code {code}."),
    }


def winget_uninstall(
    pkg_id: str,
    confirmed: bool,
    register_proc: Callable[[subprocess.Popen[str] | None], None],
    cancel_event: threading.Event,
) -> dict[str, Any]:
    if not _winget_available():
        return {"ok": False, "error": "winget is only available on Windows 10/11."}
    cleaned = pkg_id.strip()
    if not PKG_ID_PATTERN.match(cleaned):
        return {"ok": False, "error": f"Invalid winget package ID: '{cleaned}'."}

    if not confirmed:
        return {
            "ok": False,
            "requiresConfirm": True,
            "confirmTool": "uninstall_app",
            "target": cleaned,
            "source": "winget",
            "error": f"Confirm uninstalling package {cleaned}.",
        }

    code, stdout, stderr, cancelled = _run_cancellable(
        [
            "winget",
            "uninstall",
            "--id",
            cleaned,
            "--exact",
            "--accept-source-agreements",
            "--disable-interactivity",
        ],
        timeout_sec=180,
        register_proc=register_proc,
        cancel_event=cancel_event,
    )
    if cancelled:
        return {"ok": False, "cancelled": True, "error": f"Uninstall of {cleaned} cancelled by Stop."}

    combined = (stdout + "\n" + stderr).strip()
    return {
        "ok": code == 0,
        "verified": code == 0,
        "id": cleaned,
        "detail": f"Uninstalled {cleaned}." if code == 0 else "",
        "error": None if code == 0 else (combined[-500:] or f"winget uninstall exited with code {code}."),
    }
