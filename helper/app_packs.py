"""App packs for Tara Phase 7 (Chrome, File Explorer, WhatsApp, VS Code, Word, Gigabyte CC40).

Method order (Spec §6):
1. App API or command line (shell=False, validated paths/URLs)
2. Windows UI Automation (pywinauto==0.6.9)
3. Keyboard shortcuts (safe non-destructive chords only when focused)
4. Screenshot-guided clicking (NEVER auto-executed — requires explicit user approval first)

Safety rules (Spec §7):
- Never bypass Windows UAC prompts.
- WhatsApp drafts open for review only; never silently sends a message.
- Every action reports honestly when an app, CLI, or OS capability is missing.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import urllib.parse
import webbrowser
from pathlib import Path
from typing import Any

from files_tools import resolve_user_path
from web_tools import validate_public_url

IS_WINDOWS = os.name == "nt"

CHROME_PATHS = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
]

VSCODE_PATHS = [
    os.path.expandvars(r"%LOCALAPPDATA%\Programs\Microsoft VS Code\bin\code.cmd"),
    r"C:\Program Files\Microsoft VS Code\bin\code.cmd",
    os.path.expandvars(r"%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe"),
]

WORD_PATHS = [
    r"C:\Program Files\Microsoft Office\root\Office16\WINWORD.EXE",
    r"C:\Program Files (x86)\Microsoft Office\root\Office16\WINWORD.EXE",
    r"C:\Program Files\Microsoft Office\Office15\WINWORD.EXE",
]

GCC_PATHS = [
    r"C:\Program Files\GIGABYTE\Control Center\GCC.exe",
    r"C:\Program Files\GIGABYTE\Control Center\CC40.exe",
    r"C:\Program Files (x86)\GIGABYTE\Control Center\GCC.exe",
    r"C:\Program Files (x86)\GIGABYTE\Control Center\CC40.exe",
    r"C:\Program Files\ControlCenter\CC40.exe",
]


def _find_exe(which_names: tuple[str, ...], candidate_paths: list[str]) -> str | None:
    for name in which_names:
        found = shutil.which(name)
        if found:
            return found
    for raw in candidate_paths:
        p = Path(raw)
        if p.exists() and p.is_file():
            return str(p)
    return None


def _is_process_elevated() -> bool:
    if not IS_WINDOWS:
        return hasattr(os, "geteuid") and os.geteuid() == 0
    try:
        import ctypes

        return bool(ctypes.windll.shell32.IsUserAnAdmin())
    except Exception:
        return False


def _has_pywinauto() -> bool:
    try:
        import pywinauto  # noqa: F401

        return True
    except Exception:
        return False


def _send_shortcut_via_uia(window_title_re: str, keys: str) -> dict[str, Any]:
    """Use pywinauto UI Automation to focus a matching window and send a safe shortcut."""
    if not IS_WINDOWS:
        return {"ok": False, "error": "UI Automation shortcuts require Windows."}
    try:
        from pywinauto import Desktop
    except ImportError as exc:
        return {
            "ok": False,
            "error": f"pywinauto==0.6.9 is not installed. Run: pip install -r helper\\requirements.txt ({exc})",
        }
    try:
        desktop = Desktop(backend="uia")
        matches = desktop.windows(title_re=window_title_re, visible_only=True)
        if not matches:
            return {"ok": False, "error": f"No visible window matching '{window_title_re}' is open."}
        win = matches[0]
        win.set_focus()
        win.type_keys(keys, set_foreground=True)
        return {"ok": True, "method": "uia_shortcut", "window": win.window_text()}
    except Exception as exc:
        return {"ok": False, "error": f"UI Automation shortcut failed: {exc}"}


def _launch(args: list[str]) -> dict[str, Any]:
    try:
        proc = subprocess.Popen(
            args,
            shell=False,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            close_fds=True,
        )
        return {"ok": True, "pid": proc.pid, "method": "cli"}
    except Exception as exc:
        return {"ok": False, "error": f"Launch failed: {exc}"}


def _find_running_procs(names: tuple[str, ...]) -> list[dict[str, Any]]:
    try:
        import psutil
    except ImportError:
        return []
    targets = {n.lower() for n in names}
    found: list[dict[str, Any]] = []
    for proc in psutil.process_iter(["pid", "name", "exe"]):
        try:
            pname = (proc.info.get("name") or "").lower()
            if pname in targets or any(t in pname for t in targets):
                found.append(
                    {
                        "pid": proc.info["pid"],
                        "name": proc.info.get("name") or "",
                        "exe": proc.info.get("exe") or "",
                    }
                )
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue
    return found


# ---------------- 1. Chrome ----------------
def chrome_action(action: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    p = params or {}
    act = action.strip().lower()
    exe = _find_exe(("chrome", "google-chrome"), CHROME_PATHS)

    if act == "status":
        return {
            "ok": True,
            "pack": "chrome",
            "installed": exe is not None,
            "executable": exe,
            "running": bool(_find_running_procs(("chrome.exe", "chrome"))),
            "methods": ["cli", "uia_shortcut"],
        }

    if act == "open_url":
        raw_url = str(p.get("url", "")).strip()
        if not raw_url:
            return {"ok": False, "error": "Missing URL for Chrome."}
        if not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", raw_url):
            raw_url = f"https://{raw_url}"
        safe_url, url_err = validate_public_url(raw_url)
        if url_err or not safe_url:
            return {"ok": False, "error": url_err or "Invalid URL."}
        if exe:
            res = _launch([exe, safe_url])
            if res["ok"]:
                res["detail"] = f"Opened {safe_url} in Chrome."
            return res
        if not IS_WINDOWS:
            return {"ok": False, "error": "Chrome executable not found on this environment."}
        webbrowser.open(safe_url)
        return {"ok": True, "method": "system_browser", "detail": f"Opened {safe_url} in default browser (Chrome exe not found)."}

    if act == "incognito":
        if not exe:
            return {"ok": False, "error": "Google Chrome executable was not found."}
        args = [exe, "--incognito"]
        raw_url = str(p.get("url", "")).strip()
        if raw_url:
            safe_url, url_err = validate_public_url(raw_url)
            if url_err or not safe_url:
                return {"ok": False, "error": url_err or "Invalid URL."}
            args.append(safe_url)
        res = _launch(args)
        if res["ok"]:
            res["detail"] = "Opened Chrome Incognito window."
        return res

    if act == "new_tab":
        if exe:
            res = _launch([exe, "--new-tab", "chrome://newtab"])
            if res["ok"]:
                res["detail"] = "Opened a new Chrome tab."
            return res
        return _send_shortcut_via_uia(r".*Chrome.*", "^t")

    if act == "history":
        return _send_shortcut_via_uia(r".*Chrome.*", "^h")

    if act == "downloads":
        return _send_shortcut_via_uia(r".*Chrome.*", "^j")

    if act == "focus_address_bar":
        return _send_shortcut_via_uia(r".*Chrome.*", "^l")

    return {"ok": False, "error": f"Unknown Chrome action: {act}"}


# ---------------- 2. File Explorer ----------------
def explorer_action(action: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    p = params or {}
    act = action.strip().lower()

    if act == "status":
        return {
            "ok": True,
            "pack": "explorer",
            "installed": IS_WINDOWS or shutil.which("explorer.exe") is not None,
            "executable": shutil.which("explorer.exe") or (r"C:\Windows\explorer.exe" if IS_WINDOWS else None),
            "methods": ["cli", "uia_shortcut"],
        }

    if act == "focus_search":
        return _send_shortcut_via_uia(r".*Explorer.*|.*File Explorer.*", "^f")

    if act in {"open_downloads", "open_documents", "open_d_drive"}:
        if act == "open_downloads":
            target = Path("D:/Downloads") if IS_WINDOWS and Path("D:/Downloads").exists() else Path.home() / "Downloads"
        elif act == "open_documents":
            target = Path.home() / "Documents"
        else:
            target = Path("D:\\") if IS_WINDOWS and Path("D:\\").exists() else Path.home()
        if not IS_WINDOWS:
            return {"ok": False, "error": f"File Explorer requires Windows (resolved target: {target})."}
        res = _launch(["explorer.exe", str(target)])
        if res["ok"]:
            res["detail"] = f"Opened {target} in File Explorer."
        return res

    if act == "open_folder":
        raw = str(p.get("path", "")).strip()
        if not raw:
            return {"ok": False, "error": "Missing folder path."}
        resolved, err = resolve_user_path(raw)
        if err or not resolved:
            return {"ok": False, "error": err or "Invalid folder path."}
        if not resolved.exists():
            return {"ok": False, "error": f"Folder does not exist: {resolved}"}
        if not IS_WINDOWS:
            return {"ok": False, "error": f"File Explorer requires Windows (validated folder: {resolved})."}
        res = _launch(["explorer.exe", str(resolved)])
        if res["ok"]:
            res["detail"] = f"Opened folder {resolved} in File Explorer."
        return res

    if act == "reveal_file":
        raw = str(p.get("path", "")).strip()
        if not raw:
            return {"ok": False, "error": "Missing file path."}
        resolved, err = resolve_user_path(raw)
        if err or not resolved:
            return {"ok": False, "error": err or "Invalid file path."}
        if not resolved.exists():
            return {"ok": False, "error": f"File does not exist: {resolved}"}
        if not IS_WINDOWS:
            return {"ok": False, "error": f"File Explorer requires Windows (validated file: {resolved})."}
        res = _launch(["explorer.exe", f"/select,{resolved}"])
        if res["ok"]:
            res["detail"] = f"Revealed {resolved} in File Explorer."
        return res

    return {"ok": False, "error": f"Unknown File Explorer action: {act}"}


# ---------------- 3. WhatsApp ----------------
def _normalize_phone(raw: str) -> str | None:
    digits = re.sub(r"\D+", "", raw)
    if 7 <= len(digits) <= 15:
        return digits
    return None


def whatsapp_action(action: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    p = params or {}
    act = action.strip().lower()

    if act == "status":
        running = bool(_find_running_procs(("whatsapp.exe", "whatsapp")))
        return {
            "ok": True,
            "pack": "whatsapp",
            "installed": IS_WINDOWS,
            "running": running,
            "methods": ["protocol_uri", "uia_shortcut"],
            "note": "Uses official whatsapp://send URI to open drafts only. Never auto-sends without confirmation.",
        }

    if act == "open":
        if not IS_WINDOWS:
            return {"ok": False, "error": "WhatsApp Desktop requires Windows."}
        try:
            os.startfile("whatsapp://")  # type: ignore[attr-defined]
            return {"ok": True, "method": "protocol_uri", "detail": "Requested Windows to open WhatsApp."}
        except Exception as exc:
            return {"ok": False, "error": f"Could not launch WhatsApp (is it installed?): {exc}"}

    if act in {"draft_message", "send_message"}:
        raw_phone = str(p.get("phone", "")).strip()
        message = str(p.get("message", "")).strip()
        phone = _normalize_phone(raw_phone)
        if not phone:
            return {"ok": False, "error": f"Invalid phone number '{raw_phone}'. Include country code digits only (7–15 digits)."}
        if not message:
            return {"ok": False, "error": "WhatsApp message text cannot be empty."}
        if len(message) > 2000:
            return {"ok": False, "error": "WhatsApp message exceeds 2,000 characters."}

        confirmed = bool(p.get("confirmed", False))
        if act == "send_message" and not confirmed:
            return {
                "ok": False,
                "requiresConfirm": True,
                "confirmTool": "whatsapp_send",
                "target": f"+{phone}",
                "source": "WhatsApp draft via whatsapp://send URI",
                "error": f"Message: {message}",
            }

        uri = f"whatsapp://send?phone={phone}&text={urllib.parse.quote(message)}"
        if not IS_WINDOWS:
            return {
                "ok": True,
                "verified": False,
                "method": "protocol_uri_dryrun",
                "uri": uri,
                "detail": f"Validated WhatsApp draft URI for +{phone} (Windows required to open WhatsApp Desktop).",
            }
        try:
            os.startfile(uri)  # type: ignore[attr-defined]
            return {
                "ok": True,
                "method": "protocol_uri",
                "detail": (
                    f"Opened WhatsApp draft for +{phone}. Press Enter in WhatsApp to confirm final delivery "
                    "(Tara never silently bypasses WhatsApp send confirmation)."
                ),
            }
        except Exception as exc:
            return {"ok": False, "error": f"Failed to open WhatsApp URI: {exc}"}

    return {"ok": False, "error": f"Unknown WhatsApp action: {act}"}


# ---------------- 4. VS Code ----------------
def vscode_action(action: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    p = params or {}
    act = action.strip().lower()
    exe = _find_exe(("code", "code.cmd"), VSCODE_PATHS)

    if act == "status":
        return {
            "ok": True,
            "pack": "vscode",
            "installed": exe is not None,
            "executable": exe,
            "running": bool(_find_running_procs(("code.exe", "code"))),
            "methods": ["cli", "uia_shortcut"],
        }

    if not exe:
        return {"ok": False, "error": "VS Code CLI ('code') was not found on PATH or standard install folders."}

    if act == "new_window":
        res = _launch([exe, "-n"])
        if res["ok"]:
            res["detail"] = "Opened a new VS Code window."
        return res

    if act == "list_extensions":
        try:
            proc = subprocess.run(
                [exe, "--list-extensions"],
                shell=False,
                capture_output=True,
                text=True,
                timeout=15,
            )
            exts = [line.strip() for line in (proc.stdout or "").splitlines() if line.strip()]
            return {
                "ok": proc.returncode == 0,
                "extensions": exts,
                "detail": f"Found {len(exts)} installed VS Code extension(s).",
                "error": None if proc.returncode == 0 else (proc.stderr or "Failed to list extensions."),
            }
        except Exception as exc:
            return {"ok": False, "error": f"VS Code extensions check failed: {exc}"}

    if act in {"open_folder", "open_file"}:
        raw = str(p.get("path", "")).strip()
        if not raw:
            return {"ok": False, "error": "Missing path for VS Code."}
        resolved, err = resolve_user_path(raw)
        if err or not resolved:
            return {"ok": False, "error": err or "Invalid path."}
        if not resolved.exists():
            return {"ok": False, "error": f"Path does not exist: {resolved}"}
        res = _launch([exe, str(resolved)])
        if res["ok"]:
            res["detail"] = f"Opened {resolved} in VS Code."
        return res

    if act == "diff_files":
        left_raw = str(p.get("left", "")).strip()
        right_raw = str(p.get("right", "")).strip()
        left, err1 = resolve_user_path(left_raw)
        right, err2 = resolve_user_path(right_raw)
        if err1 or not left or err2 or not right:
            return {"ok": False, "error": err1 or err2 or "Invalid diff paths."}
        if not left.exists() or not right.exists():
            return {"ok": False, "error": "Both files must exist to run a VS Code diff."}
        res = _launch([exe, "--diff", str(left), str(right)])
        if res["ok"]:
            res["detail"] = f"Opened diff of {left.name} vs {right.name} in VS Code."
        return res

    return {"ok": False, "error": f"Unknown VS Code action: {act}"}


# ---------------- 5. Microsoft Word ----------------
def word_action(action: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    p = params or {}
    act = action.strip().lower()
    exe = _find_exe(("winword", "WINWORD.EXE"), WORD_PATHS)

    if act == "status":
        return {
            "ok": True,
            "pack": "word",
            "installed": exe is not None,
            "executable": exe,
            "running": bool(_find_running_procs(("winword.exe",))),
            "methods": ["cli", "com_api", "uia_shortcut"],
        }

    if not exe:
        return {"ok": False, "error": "Microsoft Word (WINWORD.EXE) is not installed on this machine."}

    if act == "new_blank":
        res = _launch([exe, "/q", "/n"])
        if res["ok"]:
            res["detail"] = "Opened a new blank Microsoft Word document."
        return res

    if act == "open_doc":
        raw = str(p.get("path", "")).strip()
        if not raw:
            return {"ok": False, "error": "Missing Word document path."}
        resolved, err = resolve_user_path(raw)
        if err or not resolved:
            return {"ok": False, "error": err or "Invalid document path."}
        if not resolved.exists():
            return {"ok": False, "error": f"Document does not exist: {resolved}"}
        res = _launch([exe, str(resolved)])
        if res["ok"]:
            res["detail"] = f"Opened {resolved} in Microsoft Word."
        return res

    return {"ok": False, "error": f"Unknown Microsoft Word action: {act}"}


# ---------------- 6. Gigabyte Control Center (CC40) ----------------
def gcc_inspect() -> dict[str, Any]:
    """Read-only diagnostic for Gigabyte Control Center (CC40). Never bypasses UAC."""
    running_procs = _find_running_procs(("cc40", "controlcenter", "gcc.exe"))
    found_path = _find_exe(("CC40.exe", "GCC.exe"), GCC_PATHS)
    elevated = _is_process_elevated()
    installed = found_path is not None or bool(running_procs)

    notes: list[str] = []
    if not IS_WINDOWS:
        notes.append("Not running on Windows; CC40 process/UAC inspection requires Windows.")
    elif not installed:
        notes.append("Gigabyte Control Center (CC40) executable was not found in standard paths or running processes.")
    else:
        if running_procs:
            notes.append(f"Detected running process: {running_procs[0]['name']} (PID {running_procs[0]['pid']}).")
        if found_path:
            notes.append(f"Found executable: {found_path}.")
        if not elevated:
            notes.append(
                "Tara helper is running unelevated. If CC40 requires Administrator rights, Windows UI Automation "
                "cannot control elevated windows and Tara will NOT bypass UAC."
            )
        else:
            notes.append("Tara helper is running elevated; UI Automation inspection is permitted.")

    return {
        "ok": True,
        "pack": "gcc",
        "installed": installed,
        "executable": found_path,
        "running": bool(running_procs),
        "processes": running_procs,
        "helperElevated": elevated,
        "requiresAdminNote": not elevated,
        "uacBypassAllowed": False,
        "methods": ["inspect_only", "uia_if_elevated"],
        "detail": " ".join(notes),
    }


def gcc_action(action: str, _params: dict[str, Any] | None = None) -> dict[str, Any]:
    act = action.strip().lower()
    if act in {"status", "inspect"}:
        return gcc_inspect()
    if act == "open":
        info = gcc_inspect()
        if not IS_WINDOWS:
            return {"ok": False, "error": "Gigabyte Control Center requires Windows."}
        exe = info.get("executable")
        if not exe:
            return {"ok": False, "error": "Gigabyte Control Center (CC40 / GCC) executable was not found."}
        if not info.get("helperElevated"):
            return {
                "ok": False,
                "error": (
                    f"Found {exe}, but CC40/GCC typically requires Administrator elevation. "
                    "Please launch it manually from Start Menu so Windows handles UAC honestly (Tara never bypasses UAC)."
                ),
                "inspect": info,
            }
        res = _launch([str(exe)])
        if res["ok"]:
            res["detail"] = f"Launched {exe}."
        return res
    return {"ok": False, "error": f"Unknown Gigabyte Control Center action: {act}"}


def dispatch_app_pack(pack: str, action: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    p_name = pack.strip().lower()
    if p_name == "chrome":
        return chrome_action(action, params)
    if p_name in {"explorer", "file_explorer", "files"}:
        return explorer_action(action, params)
    if p_name == "whatsapp":
        return whatsapp_action(action, params)
    if p_name in {"vscode", "vs_code", "code"}:
        return vscode_action(action, params)
    if p_name in {"word", "ms_word", "winword"}:
        return word_action(action, params)
    if p_name in {"gcc", "cc40", "gigabyte"}:
        return gcc_action(action, params)
    return {"ok": False, "error": f"Unknown app pack: '{pack}'. Available: chrome, explorer, whatsapp, vscode, word, gcc."}


def inspect_all_app_packs() -> dict[str, Any]:
    return {
        "ok": True,
        "platform": "win32" if IS_WINDOWS else "other",
        "pywinautoInstalled": _has_pywinauto(),
        "helperElevated": _is_process_elevated(),
        "screenshotClickingPolicy": "Disabled by default (last resort, requires explicit boss approval before any screen leaves this PC).",
        "packs": [
            chrome_action("status"),
            explorer_action("status"),
            whatsapp_action("status"),
            vscode_action("status"),
            word_action("status"),
            gcc_inspect(),
        ],
    }
