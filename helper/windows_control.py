"""Windows OS control module for Tara Phase 3.

Implements verified controls for:
- System metrics (CPU, RAM, real battery via psutil)
- Master audio volume & mute (pycaw + comtypes)
- Internal display brightness (screen_brightness_control)
- Installed apps list, safe launch, graceful close with unsaved-work detection
"""

from __future__ import annotations

import os
import re
import subprocess
import time
from pathlib import Path
from typing import Any

import psutil

IS_WINDOWS = os.name == "nt"

# Allowlisted built-in Windows utilities (launched with shell=False)
SYSTEM_APP_ALIASES: dict[str, dict[str, Any]] = {
    "notepad": {"name": "Notepad", "exe": "notepad.exe", "procs": ["notepad.exe"]},
    "calculator": {"name": "Calculator", "exe": "calc.exe", "procs": ["calculatorapp.exe", "calculator.exe", "win32calc.exe"]},
    "calc": {"name": "Calculator", "exe": "calc.exe", "procs": ["calculatorapp.exe", "calculator.exe", "win32calc.exe"]},
    "paint": {"name": "Paint", "exe": "mspaint.exe", "procs": ["mspaint.exe"]},
    "explorer": {"name": "File Explorer", "exe": "explorer.exe", "procs": ["explorer.exe"]},
    "file explorer": {"name": "File Explorer", "exe": "explorer.exe", "procs": ["explorer.exe"]},
    "files": {"name": "File Explorer", "exe": "explorer.exe", "procs": ["explorer.exe"]},
    "cmd": {"name": "Command Prompt", "exe": "cmd.exe", "procs": ["cmd.exe"]},
    "powershell": {"name": "PowerShell", "exe": "powershell.exe", "procs": ["powershell.exe"]},
    "terminal": {"name": "Windows Terminal", "exe": "wt.exe", "procs": ["windowsterminal.exe", "wt.exe"]},
    "task manager": {"name": "Task Manager", "exe": "taskmgr.exe", "procs": ["taskmgr.exe"]},
    "taskmgr": {"name": "Task Manager", "exe": "taskmgr.exe", "procs": ["taskmgr.exe"]},
    "chrome": {"name": "Google Chrome", "exe": "chrome.exe", "procs": ["chrome.exe"]},
    "google chrome": {"name": "Google Chrome", "exe": "chrome.exe", "procs": ["chrome.exe"]},
    "edge": {"name": "Microsoft Edge", "exe": "msedge.exe", "procs": ["msedge.exe"]},
    "vscode": {"name": "Visual Studio Code", "exe": "code.exe", "procs": ["code.exe"]},
    "vs code": {"name": "Visual Studio Code", "exe": "code.exe", "procs": ["code.exe"]},
    "code": {"name": "Visual Studio Code", "exe": "code.exe", "procs": ["code.exe"]},
    "word": {"name": "Microsoft Word", "exe": "winword.exe", "procs": ["winword.exe"]},
    "microsoft word": {"name": "Microsoft Word", "exe": "winword.exe", "procs": ["winword.exe"]},
    "whatsapp": {"name": "WhatsApp", "exe": "whatsapp.exe", "procs": ["whatsapp.exe", "whatsapp.root.exe"]},
    "spotify": {"name": "Spotify", "exe": "spotify.exe", "procs": ["spotify.exe"]},
}


def _require_windows() -> dict[str, Any] | None:
    if not IS_WINDOWS:
        return {
            "ok": False,
            "verified": False,
            "error": "Windows control requires running the Python helper on Windows 10/11.",
        }
    return None


def get_system_metrics() -> dict[str, Any]:
    mem = psutil.virtual_memory()
    cpu = psutil.cpu_percent(interval=None)
    bat = psutil.sensors_battery()
    return {
        "ok": True,
        "cpuPercent": round(float(cpu), 1),
        "ramUsedGb": round((mem.total - mem.available) / (1024 ** 3), 1),
        "ramTotalGb": round(mem.total / (1024 ** 3), 1),
        "ramPercent": round(float(mem.percent), 1),
        "batteryPercent": round(float(bat.percent)) if bat is not None else None,
        "batteryCharging": bool(bat.power_plugged) if bat is not None else None,
        "platform": "win32" if IS_WINDOWS else os.name,
    }


def _get_audio_endpoint():
    import comtypes
    from pycaw.pycaw import AudioUtilities

    comtypes.CoInitialize()
    devices = AudioUtilities.GetSpeakers()
    # pycaw >= 2025 exposes EndpointVolume directly on AudioDevice; older uses Activate()
    endpoint = getattr(devices, "EndpointVolume", None)
    if endpoint is not None:
        return endpoint
    from ctypes import POINTER, cast
    from comtypes import CLSCTX_ALL
    from pycaw.pycaw import IAudioEndpointVolume

    interface = devices.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None)
    return cast(interface, POINTER(IAudioEndpointVolume))


def get_volume() -> dict[str, Any]:
    guard = _require_windows()
    if guard:
        return guard
    try:
        import comtypes

        try:
            vol = _get_audio_endpoint()
            level = round(float(vol.GetMasterVolumeLevelScalar()) * 100)
            muted = bool(vol.GetMute())
            return {"ok": True, "verified": True, "level": level, "muted": muted}
        finally:
            try:
                comtypes.CoUninitialize()
            except Exception:
                pass
    except Exception as exc:
        return {"ok": False, "verified": False, "error": f"Failed to read volume: {exc}"}


def set_volume(target_level: int) -> dict[str, Any]:
    guard = _require_windows()
    if guard:
        return guard
    clamped = max(0, min(100, int(target_level)))
    try:
        import comtypes

        try:
            vol = _get_audio_endpoint()
            prev_level = round(float(vol.GetMasterVolumeLevelScalar()) * 100)
            prev_muted = bool(vol.GetMute())

            vol.SetMasterVolumeLevelScalar(clamped / 100.0, None)
            if clamped > 0 and prev_muted:
                vol.SetMute(0, None)
            time.sleep(0.08)

            read_back = round(float(vol.GetMasterVolumeLevelScalar()) * 100)
            read_muted = bool(vol.GetMute())
            verified = abs(read_back - clamped) <= 2

            return {
                "ok": verified,
                "verified": verified,
                "level": read_back,
                "muted": read_muted,
                "previousLevel": prev_level,
                "previousMuted": prev_muted,
                "detail": f"Volume set to {read_back}% (was {prev_level}%).",
                "error": None if verified else f"Requested {clamped}%, read back {read_back}%.",
            }
        finally:
            try:
                comtypes.CoUninitialize()
            except Exception:
                pass
    except Exception as exc:
        return {"ok": False, "verified": False, "error": f"Failed to set volume: {exc}"}


def set_mute(muted: bool) -> dict[str, Any]:
    guard = _require_windows()
    if guard:
        return guard
    target = bool(muted)
    try:
        import comtypes

        try:
            vol = _get_audio_endpoint()
            prev_muted = bool(vol.GetMute())
            prev_level = round(float(vol.GetMasterVolumeLevelScalar()) * 100)

            vol.SetMute(1 if target else 0, None)
            time.sleep(0.08)

            read_muted = bool(vol.GetMute())
            read_level = round(float(vol.GetMasterVolumeLevelScalar()) * 100)
            verified = read_muted == target

            return {
                "ok": verified,
                "verified": verified,
                "muted": read_muted,
                "level": 0 if read_muted else read_level,
                "rawLevel": read_level,
                "previousMuted": prev_muted,
                "previousLevel": prev_level,
                "detail": "Audio muted." if read_muted else f"Audio unmuted ({read_level}%).",
                "error": None if verified else f"Expected mute={target}, read back {read_muted}.",
            }
        finally:
            try:
                comtypes.CoUninitialize()
            except Exception:
                pass
    except Exception as exc:
        return {"ok": False, "verified": False, "error": f"Failed to toggle mute: {exc}"}


def get_brightness() -> dict[str, Any]:
    guard = _require_windows()
    if guard:
        return guard
    try:
        import screen_brightness_control as sbc

        levels = sbc.get_brightness(display=0)
        level = int(levels[0] if isinstance(levels, list) else levels)
        return {"ok": True, "verified": True, "level": level}
    except Exception as exc:
        return {"ok": False, "verified": False, "error": f"Failed to read internal display brightness: {exc}"}


def set_brightness(target_level: int) -> dict[str, Any]:
    guard = _require_windows()
    if guard:
        return guard
    clamped = max(0, min(100, int(target_level)))
    try:
        import screen_brightness_control as sbc

        prev_raw = sbc.get_brightness(display=0)
        prev_level = int(prev_raw[0] if isinstance(prev_raw, list) else prev_raw)

        sbc.set_brightness(clamped, display=0)
        time.sleep(0.15)

        read_raw = sbc.get_brightness(display=0)
        read_back = int(read_raw[0] if isinstance(read_raw, list) else read_raw)
        verified = abs(read_back - clamped) <= 3

        return {
            "ok": verified,
            "verified": verified,
            "level": read_back,
            "previousLevel": prev_level,
            "detail": f"Internal screen brightness set to {read_back}% (was {prev_level}%).",
            "error": None if verified else f"Requested {clamped}%, read back {read_back}%.",
        }
    except Exception as exc:
        return {"ok": False, "verified": False, "error": f"Failed to set internal screen brightness: {exc}"}


def list_installed_apps() -> dict[str, Any]:
    guard = _require_windows()
    if guard:
        return guard

    apps: dict[str, dict[str, str]] = {}
    for key, info in SYSTEM_APP_ALIASES.items():
        apps[info["name"].lower()] = {
            "name": info["name"],
            "path": info["exe"],
            "kind": "system",
        }

    start_dirs = [
        Path(os.environ.get("PROGRAMDATA", r"C:\ProgramData")) / r"Microsoft\Windows\Start Menu\Programs",
        Path(os.environ.get("APPDATA", "")) / r"Microsoft\Windows\Start Menu\Programs",
    ]
    for base in start_dirs:
        if not base.exists():
            continue
        for lnk in base.rglob("*.lnk"):
            stem = lnk.stem.strip()
            low = stem.lower()
            if not stem or any(skip in low for skip in ("uninstall", "readme", "help", "documentation")):
                continue
            apps.setdefault(
                low,
                {
                    "name": stem,
                    "path": str(lnk),
                    "kind": "shortcut",
                },
            )

    sorted_apps = sorted(apps.values(), key=lambda x: x["name"].lower())
    return {"ok": True, "apps": sorted_apps, "count": len(sorted_apps)}


def _resolve_app(query: str) -> dict[str, Any] | None:
    cleaned = re.sub(r"\s+", " ", query.strip().lower())
    if not cleaned:
        return None

    if cleaned in SYSTEM_APP_ALIASES:
        info = SYSTEM_APP_ALIASES[cleaned]
        return {
            "name": info["name"],
            "target": info["exe"],
            "kind": "exe",
            "procs": [p.lower() for p in info["procs"]],
        }

    # Exact or substring match against Start Menu shortcuts
    installed = list_installed_apps()
    if installed.get("ok"):
        apps = installed["apps"]
        for item in apps:
            if item["name"].lower() == cleaned:
                stem = Path(item["path"]).stem.lower()
                return {
                    "name": item["name"],
                    "target": item["path"],
                    "kind": item["kind"],
                    "procs": [f"{cleaned}.exe", f"{stem}.exe"],
                }
        for item in apps:
            if cleaned in item["name"].lower():
                stem = Path(item["path"]).stem.lower()
                return {
                    "name": item["name"],
                    "target": item["path"],
                    "kind": item["kind"],
                    "procs": [f"{cleaned}.exe", f"{stem}.exe", cleaned],
                }
    return None


def _is_process_running(proc_hints: list[str], name_hint: str) -> list[psutil.Process]:
    matches: list[psutil.Process] = []
    normalized_name = name_hint.lower()
    for proc in psutil.process_iter(["pid", "name"]):
        try:
            pname = (proc.info.get("name") or "").lower()
            if not pname:
                continue
            if pname in proc_hints or normalized_name in pname.replace(".exe", ""):
                matches.append(proc)
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue
    return matches


def open_app(app_query: str) -> dict[str, Any]:
    guard = _require_windows()
    if guard:
        return guard

    resolved = _resolve_app(app_query)
    if not resolved:
        return {
            "ok": False,
            "verified": False,
            "error": f'Could not find installed app matching "{app_query}".',
        }

    name = resolved["name"]
    target = resolved["target"]
    proc_hints = resolved["procs"]

    try:
        before_pids = {p.pid for p in _is_process_running(proc_hints, app_query)}

        if resolved["kind"] == "shortcut":
            os.startfile(target)  # type: ignore[attr-defined]
        else:
            subprocess.Popen(
                [target],
                shell=False,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                close_fds=True,
            )

        # Verify process started (poll up to 5 seconds)
        started = False
        deadline = time.time() + 5.0
        while time.time() < deadline:
            current = _is_process_running(proc_hints, app_query)
            if current and (any(p.pid not in before_pids for p in current) or len(current) > 0):
                started = True
                break
            time.sleep(0.25)

        return {
            "ok": started,
            "verified": started,
            "appName": name,
            "detail": f"Opened {name} and verified it is running."
            if started
            else f"Launched {name}, but could not verify its running process within 5s.",
            "error": None if started else f"Launch verification timed out for {name}.",
        }
    except Exception as exc:
        return {
            "ok": False,
            "verified": False,
            "appName": name,
            "error": f"Failed to open {name}: {exc}",
        }


def _find_windows_for_pids(pids: set[int]) -> list[tuple[int, str]]:
    windows: list[tuple[int, str]] = []
    try:
        import win32gui
        import win32process

        def callback(hwnd: int, _extra: Any) -> bool:
            if not win32gui.IsWindowVisible(hwnd):
                return True
            title = win32gui.GetWindowText(hwnd).strip()
            if not title:
                return True
            _, pid = win32process.GetWindowThreadProcessId(hwnd)
            if pid in pids:
                windows.append((hwnd, title))
            return True

        win32gui.EnumWindows(callback, None)
    except Exception:
        pass
    return windows


def _looks_unsaved(title: str) -> bool:
    t = title.strip()
    if t.startswith("*") or t.endswith("*") or " • " in t or "●" in t:
        return True
    low = t.lower()
    return any(tok in low for tok in ("unsaved", "modified", "(unsaved)"))


def close_app(app_query: str, confirmed: bool = False) -> dict[str, Any]:
    guard = _require_windows()
    if guard:
        return guard

    resolved = _resolve_app(app_query)
    name = resolved["name"] if resolved else app_query.strip()
    proc_hints = resolved["procs"] if resolved else [f"{app_query.strip().lower()}.exe", app_query.strip().lower()]

    matches = _is_process_running(proc_hints, app_query)
    if not matches:
        return {
            "ok": False,
            "verified": False,
            "appName": name,
            "error": f"{name} is not currently running.",
        }

    pids = {p.pid for p in matches}
    windows = _find_windows_for_pids(pids)
    unsaved_titles = [title for _, title in windows if _looks_unsaved(title)]

    if unsaved_titles and not confirmed:
        return {
            "ok": False,
            "requiresConfirm": True,
            "verified": False,
            "appName": name,
            "unsavedTitles": unsaved_titles,
            "error": f"{name} appears to have unsaved work ({unsaved_titles[0]}). Confirm before closing.",
        }

    try:
        import win32con
        import win32gui

        for hwnd, _title in windows:
            try:
                win32gui.PostMessage(hwnd, win32con.WM_CLOSE, 0, 0)
            except Exception:
                pass

        # If process has no visible top-level window, ask politely via terminate()
        if not windows:
            for proc in matches:
                try:
                    proc.terminate()
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    pass

        # Poll up to 4s to verify closure
        deadline = time.time() + 4.0
        remaining: list[psutil.Process] = matches
        while time.time() < deadline:
            remaining = _is_process_running(proc_hints, app_query)
            if not remaining:
                return {
                    "ok": True,
                    "verified": True,
                    "appName": name,
                    "detail": f"Closed {name} and verified process exited.",
                }
            time.sleep(0.25)

        return {
            "ok": False,
            "verified": False,
            "appName": name,
            "error": f"{name} is still running (it may be showing a Save changes prompt).",
        }
    except Exception as exc:
        return {
            "ok": False,
            "verified": False,
            "appName": name,
            "error": f"Failed to close {name}: {exc}",
        }
