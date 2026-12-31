"""Windows OS control module for Tara Phase 3.

Implements verified controls for:
- System metrics (CPU, RAM, real battery via psutil)
- Master audio volume & mute (pycaw + comtypes)
- Internal display brightness (screen_brightness_control)
- Installed apps list, safe launch, graceful close with unsaved-work detection
"""

from __future__ import annotations

import difflib
import json
import os
import re
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any

import psutil

IS_WINDOWS = os.name == "nt"

# Allowlisted built-in Windows utilities & common desktop apps (launched with shell=False)
SYSTEM_APP_ALIASES: dict[str, dict[str, Any]] = {
    "notepad": {"name": "Notepad", "exe": "notepad.exe", "procs": ["notepad.exe"]},
    "calculator": {"name": "Calculator", "exe": "calc.exe", "procs": ["calculatorapp.exe", "calculator.exe", "win32calc.exe"]},
    "calc": {"name": "Calculator", "exe": "calc.exe", "procs": ["calculatorapp.exe", "calculator.exe", "win32calc.exe"]},
    "paint": {"name": "Paint", "exe": "mspaint.exe", "procs": ["mspaint.exe"]},
    "ms paint": {"name": "Paint", "exe": "mspaint.exe", "procs": ["mspaint.exe"]},
    "explorer": {"name": "File Explorer", "exe": "explorer.exe", "procs": ["explorer.exe"]},
    "file explorer": {"name": "File Explorer", "exe": "explorer.exe", "procs": ["explorer.exe"]},
    "files": {"name": "File Explorer", "exe": "explorer.exe", "procs": ["explorer.exe"]},
    "cmd": {"name": "Command Prompt", "exe": "cmd.exe", "procs": ["cmd.exe"]},
    "command prompt": {"name": "Command Prompt", "exe": "cmd.exe", "procs": ["cmd.exe"]},
    "powershell": {"name": "PowerShell", "exe": "powershell.exe", "procs": ["powershell.exe", "pwsh.exe"]},
    "terminal": {"name": "Windows Terminal", "exe": "wt.exe", "procs": ["windowsterminal.exe", "wt.exe"]},
    "windows terminal": {"name": "Windows Terminal", "exe": "wt.exe", "procs": ["windowsterminal.exe", "wt.exe"]},
    "task manager": {"name": "Task Manager", "exe": "taskmgr.exe", "procs": ["taskmgr.exe"]},
    "taskmgr": {"name": "Task Manager", "exe": "taskmgr.exe", "procs": ["taskmgr.exe"]},
    "settings": {"name": "Windows Settings", "uri": "ms-settings:", "procs": ["systemsettings.exe"]},
    "windows settings": {"name": "Windows Settings", "uri": "ms-settings:", "procs": ["systemsettings.exe"]},
    "microsoft store": {"name": "Microsoft Store", "uri": "ms-windows-store:", "procs": ["winstore.app.exe"]},
    "store": {"name": "Microsoft Store", "uri": "ms-windows-store:", "procs": ["winstore.app.exe"]},
    "chrome": {"name": "Google Chrome", "exe": "chrome.exe", "procs": ["chrome.exe"]},
    "google chrome": {"name": "Google Chrome", "exe": "chrome.exe", "procs": ["chrome.exe"]},
    "edge": {"name": "Microsoft Edge", "exe": "msedge.exe", "procs": ["msedge.exe"]},
    "ms edge": {"name": "Microsoft Edge", "exe": "msedge.exe", "procs": ["msedge.exe"]},
    "microsoft edge": {"name": "Microsoft Edge", "exe": "msedge.exe", "procs": ["msedge.exe"]},
    "brave": {"name": "Brave", "exe": "brave.exe", "procs": ["brave.exe"]},
    "firefox": {"name": "Mozilla Firefox", "exe": "firefox.exe", "procs": ["firefox.exe"]},
    "mozilla firefox": {"name": "Mozilla Firefox", "exe": "firefox.exe", "procs": ["firefox.exe"]},
    "opera": {"name": "Opera", "exe": "opera.exe", "procs": ["opera.exe"]},
    "vscode": {"name": "Visual Studio Code", "exe": "code.exe", "procs": ["code.exe"]},
    "vs code": {"name": "Visual Studio Code", "exe": "code.exe", "procs": ["code.exe"]},
    "visual studio code": {"name": "Visual Studio Code", "exe": "code.exe", "procs": ["code.exe"]},
    "code": {"name": "Visual Studio Code", "exe": "code.exe", "procs": ["code.exe"]},
    "word": {"name": "Microsoft Word", "exe": "winword.exe", "procs": ["winword.exe"]},
    "microsoft word": {"name": "Microsoft Word", "exe": "winword.exe", "procs": ["winword.exe"]},
    "excel": {"name": "Microsoft Excel", "exe": "excel.exe", "procs": ["excel.exe"]},
    "microsoft excel": {"name": "Microsoft Excel", "exe": "excel.exe", "procs": ["excel.exe"]},
    "powerpoint": {"name": "Microsoft PowerPoint", "exe": "powerpnt.exe", "procs": ["powerpnt.exe"]},
    "microsoft powerpoint": {"name": "Microsoft PowerPoint", "exe": "powerpnt.exe", "procs": ["powerpnt.exe"]},
    "outlook": {"name": "Microsoft Outlook", "exe": "outlook.exe", "procs": ["outlook.exe", "olk.exe"]},
    "onenote": {"name": "OneNote", "exe": "onenote.exe", "procs": ["onenote.exe"]},
    "whatsapp": {"name": "WhatsApp", "exe": "whatsapp.exe", "procs": ["whatsapp.exe", "whatsapp.root.exe"]},
    "spotify": {"name": "Spotify", "exe": "spotify.exe", "procs": ["spotify.exe"]},
    "discord": {"name": "Discord", "exe": "discord.exe", "procs": ["discord.exe"]},
    "telegram": {"name": "Telegram", "exe": "telegram.exe", "procs": ["telegram.exe"]},
    "steam": {"name": "Steam", "exe": "steam.exe", "procs": ["steam.exe"]},
    "vlc": {"name": "VLC Media Player", "exe": "vlc.exe", "procs": ["vlc.exe"]},
    "obs": {"name": "OBS Studio", "exe": "obs64.exe", "procs": ["obs64.exe", "obs32.exe"]},
    "obs studio": {"name": "OBS Studio", "exe": "obs64.exe", "procs": ["obs64.exe", "obs32.exe"]},
    "zoom": {"name": "Zoom", "exe": "zoom.exe", "procs": ["zoom.exe"]},
    "teams": {"name": "Microsoft Teams", "exe": "ms-teams.exe", "procs": ["ms-teams.exe", "teams.exe"]},
    "microsoft teams": {"name": "Microsoft Teams", "exe": "ms-teams.exe", "procs": ["ms-teams.exe", "teams.exe"]},
}

# Vendor/noise words stripped during secondary matching so "microsoft bing" matches "Bing"
_VENDOR_NOISE_WORDS = {
    "microsoft", "ms", "windows", "google", "mozilla", "adobe", "app", "application",
    "desktop", "software", "program", "browser", "client", "player", "the", "my",
}

_FUZZY_VENDOR_PREFIXES = ("microsoft", "windows", "google", "mozilla", "adobe")

_SKIP_EXE_TOKENS = (
    "unins", "uninstall", "setup", "installer", "update", "updater", "helper",
    "crash", "report", "vc_redist", "vcredist", "redist", "dxsetup", "elevation",
)

_SKIP_SHORTCUT_TOKENS = ("uninstall", "readme", "documentation", "manual", "license", "release notes")

_APP_CACHE_TTL_SEC = 60.0
_app_cache_ts: float = 0.0
_app_cache_items: list[dict[str, Any]] = []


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


def _normalize_text(value: str) -> str:
    cleaned = re.sub(r"[^a-z0-9\s]+", " ", value.lower())
    return re.sub(r"\s+", " ", cleaned).strip()


def _is_vendor_or_noise(token: str) -> bool:
    if token in _VENDOR_NOISE_WORDS:
        return True
    if len(token) >= 5:
        for vendor in _FUZZY_VENDOR_PREFIXES:
            if difflib.SequenceMatcher(None, token, vendor).ratio() >= 0.84:
                return True
    return False


def _strip_noise_tokens(norm: str) -> str:
    raw_tokens = [t for t in norm.split() if t]
    if len(raw_tokens) <= 1:
        return norm
    tokens = [t for t in raw_tokens if not _is_vendor_or_noise(t)]
    return " ".join(tokens) if tokens else norm


def _is_good_exe_candidate(exe_path: Path) -> bool:
    name = exe_path.name.lower()
    if not name.endswith(".exe"):
        return False
    return not any(tok in name for tok in _SKIP_EXE_TOKENS)


def _list_fixed_drive_roots() -> list[Path]:
    """Return available drive roots (C:\\, D:\\, E:\\, ...) so apps on ANY drive are found."""
    roots: list[Path] = []
    if not IS_WINDOWS:
        return roots
    for letter in "CDEFGHIJKLMNOPQRSTUVWXYZ":
        root = Path(f"{letter}:\\")
        try:
            if root.exists():
                roots.append(root)
        except OSError:
            continue
    return roots


def _clean_registry_path(raw: str) -> str | None:
    if not raw:
        return None
    s = raw.strip()
    if s.startswith('"'):
        end = s.find('"', 1)
        if end > 1:
            s = s[1:end]
    else:
        # Strip trailing icon index like ",0" or arguments after ".exe"
        exe_idx = s.lower().find(".exe")
        if exe_idx > 0:
            s = s[: exe_idx + 4]
        else:
            s = s.split(",", 1)[0].strip()
    s = os.path.expandvars(s.strip().strip('"'))
    if not s:
        return None
    try:
        p = Path(s)
        if p.is_file() and _is_good_exe_candidate(p):
            return str(p)
    except OSError:
        return None
    return None


def _discover_start_apps() -> list[dict[str, Any]]:
    """Query Windows Get-StartApps to include ALL Microsoft Store / UWP / Edge PWA apps."""
    if not IS_WINDOWS:
        return []
    ps_exe = shutil.which("powershell.exe") or shutil.which("powershell")
    if not ps_exe:
        return []
    try:
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        proc = subprocess.run(
            [
                ps_exe,
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress",
            ],
            capture_output=True,
            text=True,
            timeout=8,
            shell=False,
            creationflags=creationflags,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return []
        raw_data = json.loads(proc.stdout.strip())
        entries = raw_data if isinstance(raw_data, list) else [raw_data]
        results: list[dict[str, Any]] = []
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            name = str(entry.get("Name") or "").strip()
            app_id = str(entry.get("AppID") or "").strip()
            if not name or not app_id:
                continue
            low_name = name.lower()
            if any(tok in low_name for tok in _SKIP_SHORTCUT_TOKENS):
                continue
            # Build honest process hints from AppID or name (avoid guessing random binaries)
            proc_hints: list[str] = []
            if app_id.lower().endswith(".exe"):
                proc_hints.append(Path(app_id).name.lower())
            elif "!" in app_id:
                pkg = app_id.split("!", 1)[0]
                pkg_short = pkg.split("_", 1)[0].split(".")[-1].lower()
                if pkg_short:
                    proc_hints.append(f"{pkg_short}.exe")
            norm_n = re.sub(r"[^a-z0-9]", "", low_name)
            if norm_n:
                proc_hints.append(f"{norm_n}.exe")
            if "edge" in low_name or "_crx_" in app_id.lower():
                proc_hints.append("msedge.exe")
            if "chrome" in low_name:
                proc_hints.append("chrome.exe")

            results.append(
                {
                    "name": name,
                    "path": f"shell:AppsFolder\\{app_id}",
                    "appId": app_id,
                    "kind": "uwp",
                    "source": "startapps",
                    "procs": list(dict.fromkeys(proc_hints)),
                    "installDir": "",
                }
            )
        return results
    except Exception:
        return []


def _discover_registry_apps() -> list[dict[str, Any]]:
    """Scan HKLM/HKCU App Paths and Uninstall keys (covers both C: and D: installs)."""
    if not IS_WINDOWS:
        return []
    items: list[dict[str, Any]] = []
    try:
        import winreg
    except ImportError:
        return items

    # 1. App Paths
    app_paths_key = r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths"
    for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
        try:
            with winreg.OpenKey(hive, app_paths_key) as root_key:
                idx = 0
                while True:
                    try:
                        sub_name = winreg.EnumKey(root_key, idx)
                        idx += 1
                    except OSError:
                        break
                    try:
                        with winreg.OpenKey(root_key, sub_name) as sk:
                            val, _ = winreg.QueryValueEx(sk, "")
                            exe_path = _clean_registry_path(str(val))
                            if exe_path:
                                p = Path(exe_path)
                                items.append(
                                    {
                                        "name": p.stem.replace("_", " ").replace("-", " ").strip().title()
                                        if p.stem.islower()
                                        else p.stem,
                                        "path": exe_path,
                                        "kind": "exe",
                                        "source": "app_paths",
                                        "procs": [p.name.lower()],
                                        "installDir": str(p.parent),
                                    }
                                )
                    except OSError:
                        continue
        except OSError:
            continue

    # 2. Uninstall registry entries (DisplayName + DisplayIcon / InstallLocation across C:, D:, ...)
    uninstall_keys = [
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
        (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
    ]
    for hive, subkey in uninstall_keys:
        try:
            with winreg.OpenKey(hive, subkey) as root_key:
                idx = 0
                while True:
                    try:
                        entry_name = winreg.EnumKey(root_key, idx)
                        idx += 1
                    except OSError:
                        break
                    try:
                        with winreg.OpenKey(root_key, entry_name) as sk:
                            try:
                                display_name = str(winreg.QueryValueEx(sk, "DisplayName")[0]).strip()
                            except OSError:
                                continue
                            if not display_name:
                                continue
                            low = display_name.lower()
                            if any(
                                skip in low
                                for skip in (
                                    "update for ", "security update", "redistributable",
                                    "runtime", "sdk", "driver", "documentation", "kb",
                                )
                            ):
                                continue

                            exe_path: str | None = None
                            install_dir = ""
                            try:
                                raw_icon = str(winreg.QueryValueEx(sk, "DisplayIcon")[0])
                                exe_path = _clean_registry_path(raw_icon)
                            except OSError:
                                pass
                            try:
                                raw_loc = os.path.expandvars(
                                    str(winreg.QueryValueEx(sk, "InstallLocation")[0]).strip().strip('"')
                                )
                                if raw_loc and Path(raw_loc).is_dir():
                                    install_dir = raw_loc
                            except OSError:
                                pass

                            if not exe_path and install_dir:
                                loc_path = Path(install_dir)
                                try:
                                    exes = [p for p in loc_path.iterdir() if p.is_file() and _is_good_exe_candidate(p)]
                                    if exes:
                                        norm_disp = _normalize_text(display_name)
                                        exes.sort(
                                            key=lambda p: difflib.SequenceMatcher(
                                                None, norm_disp, _normalize_text(p.stem)
                                            ).ratio(),
                                            reverse=True,
                                        )
                                        exe_path = str(exes[0])
                                except OSError:
                                    pass

                            if exe_path:
                                p = Path(exe_path)
                                items.append(
                                    {
                                        "name": display_name,
                                        "path": exe_path,
                                        "kind": "exe",
                                        "source": "registry",
                                        "procs": [p.name.lower()],
                                        "installDir": install_dir or str(p.parent),
                                    }
                                )
                    except OSError:
                        continue
        except OSError:
            continue

    return items


def _discover_shortcuts() -> list[dict[str, Any]]:
    """Scan Start Menu AND Desktop shortcuts (including OneDrive Desktop)."""
    if not IS_WINDOWS:
        return []
    candidate_dirs = [
        Path(os.environ.get("PROGRAMDATA", r"C:\ProgramData")) / r"Microsoft\Windows\Start Menu\Programs",
        Path(os.environ.get("APPDATA", "")) / r"Microsoft\Windows\Start Menu\Programs",
        Path.home() / "Desktop",
        Path(os.environ.get("PUBLIC", r"C:\Users\Public")) / "Desktop",
    ]
    onedrive = os.environ.get("OneDrive") or os.environ.get("OneDriveConsumer") or ""
    if onedrive:
        candidate_dirs.append(Path(onedrive) / "Desktop")

    results: list[dict[str, Any]] = []
    seen_paths: set[str] = set()
    for base in candidate_dirs:
        if not str(base) or not base.exists():
            continue
        try:
            for lnk in base.rglob("*.lnk"):
                norm_p = str(lnk).lower()
                if norm_p in seen_paths:
                    continue
                seen_paths.add(norm_p)
                stem = lnk.stem.strip()
                low = stem.lower()
                if not stem or any(skip in low for skip in _SKIP_SHORTCUT_TOKENS):
                    continue
                results.append(
                    {
                        "name": stem,
                        "path": str(lnk),
                        "kind": "shortcut",
                        "source": "shortcut",
                        "procs": [f"{low}.exe", f"{re.sub(r'[^a-z0-9]', '', low)}.exe"],
                        "installDir": "",
                    }
                )
        except OSError:
            continue
    return results


def _discover_drive_folders() -> list[dict[str, Any]]:
    """Shallow scan of common install folders across ALL fixed drives (C:, D:, E:, ...)."""
    if not IS_WINDOWS:
        return []
    scan_roots: list[Path] = []
    for root in _list_fixed_drive_roots():
        for sub in ("Program Files", "Program Files (x86)", "Apps", "Programs", "Software", "Games"):
            cand = root / sub
            try:
                if cand.is_dir():
                    scan_roots.append(cand)
            except OSError:
                continue

    local_programs = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs"
    if str(local_programs) and local_programs.is_dir():
        scan_roots.append(local_programs)

    results: list[dict[str, Any]] = []
    seen_exes: set[str] = set()
    for base in scan_roots:
        try:
            children = list(base.iterdir())
        except OSError:
            continue
        for child in children:
            if not child.is_dir():
                continue
            low_dir = child.name.lower()
            if low_dir in {"windowsapps", "common files", "windows defender", "internet explorer", "uninstall information"}:
                continue
            # Depth 1 inside each app folder (and depth 2 only for a `bin`/`app` subdir)
            exes: list[Path] = []
            try:
                for p in child.iterdir():
                    if p.is_file() and _is_good_exe_candidate(p):
                        exes.append(p)
                    elif p.is_dir() and p.name.lower() in {"bin", "app", "application", "x64"}:
                        for sub_p in p.iterdir():
                            if sub_p.is_file() and _is_good_exe_candidate(sub_p):
                                exes.append(sub_p)
            except OSError:
                continue
            if not exes:
                continue
            norm_folder = _normalize_text(child.name)
            exes.sort(
                key=lambda p: difflib.SequenceMatcher(None, norm_folder, _normalize_text(p.stem)).ratio(),
                reverse=True,
            )
            best = exes[0]
            key = str(best).lower()
            if key in seen_exes:
                continue
            seen_exes.add(key)
            results.append(
                {
                    "name": child.name,
                    "path": str(best),
                    "kind": "exe",
                    "source": "drive_scan",
                    "procs": [best.name.lower()],
                    "installDir": str(best.parent),
                }
            )
    return results


def _collect_installed_apps(force_refresh: bool = False) -> list[dict[str, Any]]:
    global _app_cache_ts, _app_cache_items
    now = time.monotonic()
    if not force_refresh and _app_cache_items and (now - _app_cache_ts) < _APP_CACHE_TTL_SEC:
        return _app_cache_items

    by_key: dict[str, dict[str, Any]] = {}

    def _add(item: dict[str, Any]) -> None:
        key = _normalize_text(item.get("name", ""))
        if not key:
            return
        existing = by_key.get(key)
        if existing is None:
            by_key[key] = item
            return
        # Prefer richer metadata (uwp/shortcut/exe with installDir and real procs)
        priority = {"system": 4, "startapps": 3, "app_paths": 3, "shortcut": 2, "registry": 2, "drive_scan": 1}
        if priority.get(item.get("source", ""), 0) > priority.get(existing.get("source", ""), 0):
            by_key[key] = item
        elif not existing.get("installDir") and item.get("installDir"):
            existing["installDir"] = item["installDir"]

    # 1. Built-in allowlisted aliases
    for _alias, info in SYSTEM_APP_ALIASES.items():
        if "uri" in info:
            _add(
                {
                    "name": info["name"],
                    "path": info["uri"],
                    "kind": "uri",
                    "source": "system",
                    "procs": [p.lower() for p in info["procs"]],
                    "installDir": "",
                }
            )
        else:
            _add(
                {
                    "name": info["name"],
                    "path": info["exe"],
                    "kind": "exe",
                    "source": "system",
                    "procs": [p.lower() for p in info["procs"]],
                    "installDir": "",
                }
            )

    # 2. Store / UWP / Edge PWAs (includes Microsoft Bing, Store, Settings, Photos, etc.)
    for item in _discover_start_apps():
        _add(item)

    # 3. Start Menu & Desktop shortcuts
    for item in _discover_shortcuts():
        _add(item)

    # 4. Registry App Paths & Uninstall (across C:, D:, and all drives)
    for item in _discover_registry_apps():
        _add(item)

    # 5. Shallow scan across all fixed drives (C:, D:, E:, ...)
    for item in _discover_drive_folders():
        _add(item)

    sorted_items = sorted(by_key.values(), key=lambda x: str(x["name"]).lower())
    _app_cache_items = sorted_items
    _app_cache_ts = now
    return sorted_items


def list_installed_apps(force_refresh: bool = True) -> dict[str, Any]:
    guard = _require_windows()
    if guard:
        return guard

    apps = _collect_installed_apps(force_refresh=force_refresh)
    compact = [
        {
            "name": a["name"],
            "path": a["path"],
            "kind": a["kind"],
            "source": a.get("source", "unknown"),
        }
        for a in apps
    ]
    return {"ok": True, "apps": compact, "count": len(compact)}


def score_app_match(query: str, candidate_name: str, candidate_extra: str = "") -> float:
    """Deterministic multi-tier scoring so natural phrases & minor typos resolve accurately."""
    q_norm = _normalize_text(query)
    c_norm = _normalize_text(candidate_name)
    if not q_norm or not c_norm:
        return 0.0

    # 1. Exact full match
    if q_norm == c_norm:
        return 1.0

    q_core = _strip_noise_tokens(q_norm)
    c_core = _strip_noise_tokens(c_norm)

    # 2. Exact match after stripping vendor/noise words ("microsoft bing" <-> "bing")
    if q_core and c_core and q_core == c_core:
        # Slight penalty if candidate is a specialized companion like "Bing Wallpaper" when user said "bing"
        return 0.96

    q_tokens = q_core.split()
    c_tokens = c_core.split()
    c_all_tokens = c_norm.split()

    # Penalty for companion/secondary tools unless the user asked for them
    companion_penalty = 0.0
    for word in ("wallpaper", "updater", "installer", "helper", "launcher", "service", "dev", "beta", "canary"):
        if word in c_all_tokens and word not in q_norm.split():
            companion_penalty = 0.14
            break

    # 3. All meaningful query tokens present as whole words in candidate
    if q_tokens and all(tok in c_all_tokens for tok in q_tokens):
        overlap = len(q_tokens) / max(1, len(c_tokens))
        return max(0.0, 0.86 + 0.08 * overlap - companion_penalty)

    # 4. Whole-word substring match
    if len(q_core) >= 3 and re.search(rf"\b{re.escape(q_core)}\b", c_norm):
        return max(0.0, 0.85 - companion_penalty)
    if len(q_norm) >= 3 and q_norm in c_norm:
        return max(0.0, 0.82 - companion_penalty)

    # 5. Match against executable stem / AppID (e.g. "msedge" or "winword")
    extra_norm = _normalize_text(candidate_extra)
    if q_core and extra_norm and (q_core == extra_norm or re.search(rf"\b{re.escape(q_core)}\b", extra_norm)):
        return max(0.0, 0.80 - companion_penalty)

    # 6. Fuzzy similarity for minor typos ("microsft bing", "chrme", "notpad")
    ratio_full = difflib.SequenceMatcher(None, q_norm, c_norm).ratio()
    ratio_core = difflib.SequenceMatcher(None, q_core, c_core).ratio() if (q_core and c_core) else 0.0
    # Best single-word fuzzy match for multi-word names
    best_word = 0.0
    if len(q_tokens) == 1 and len(q_tokens[0]) >= 4:
        for ct in c_tokens:
            if len(ct) >= 3:
                best_word = max(best_word, difflib.SequenceMatcher(None, q_tokens[0], ct).ratio())
    best_fuzzy = max(ratio_full, ratio_core, best_word * 0.94)
    return max(0.0, best_fuzzy - companion_penalty)


def rank_apps(query: str, apps: list[dict[str, Any]], limit: int = 5) -> list[tuple[float, dict[str, Any]]]:
    scored: list[tuple[float, dict[str, Any]]] = []
    for item in apps:
        extra = " ".join(
            [
                str(item.get("appId", "")),
                Path(str(item.get("path", ""))).stem if item.get("kind") in {"exe", "shortcut"} else "",
            ]
        )
        score = score_app_match(query, str(item.get("name", "")), extra)
        if score > 0.35:
            scored.append((score, item))
    # Prioritize higher score, then source priority (system/uwp/app_paths over drive_scan)
    source_rank = {"system": 4, "startapps": 3, "app_paths": 3, "shortcut": 2, "registry": 2, "drive_scan": 1}
    scored.sort(key=lambda pair: (round(pair[0], 3), source_rank.get(pair[1].get("source", ""), 0)), reverse=True)
    return scored[:limit]


def _resolve_app(query: str, apps: list[dict[str, Any]] | None = None) -> tuple[dict[str, Any] | None, list[str]]:
    cleaned = _normalize_text(query)
    if not cleaned:
        return None, []

    catalog = apps if apps is not None else _collect_installed_apps(force_refresh=False)

    # First check explicit aliases (if user typed "edge", "vs code", "ms paint", etc.)
    if cleaned in SYSTEM_APP_ALIASES:
        info = SYSTEM_APP_ALIASES[cleaned]
        target = info.get("uri") or info.get("exe", "")
        kind = "uri" if "uri" in info else "exe"
        return {
            "name": info["name"],
            "target": target,
            "kind": kind,
            "procs": [p.lower() for p in info["procs"]],
            "installDir": "",
            "score": 1.0,
        }, []

    # Score against FULL discovered catalog (StartApps/UWP + shortcuts + Registry + C:/D: drives)
    ranked = rank_apps(query, catalog, limit=5)
    if ranked and ranked[0][0] >= 0.72:
        best = ranked[0][1]
        return {
            "name": best["name"],
            "target": best["path"],
            "kind": best["kind"],
            "procs": [p.lower() for p in best.get("procs", [])],
            "installDir": str(best.get("installDir", "")),
            "score": round(ranked[0][0], 3),
        }, [str(item["name"]) for _, item in ranked[1:4]]

    suggestions = [str(item["name"]) for _, item in ranked[:5]]
    return None, suggestions


def _is_process_running(
    proc_hints: list[str],
    name_hint: str,
    install_dir: str = "",
) -> list[psutil.Process]:
    matches: list[psutil.Process] = []
    hint_set = {h.lower() for h in proc_hints if h}
    norm_name = _normalize_text(_strip_noise_tokens(_normalize_text(name_hint))).replace(" ", "")
    norm_install = install_dir.lower().rstrip("\\/") if install_dir else ""

    for proc in psutil.process_iter(["pid", "name", "exe"]):
        try:
            pname = (proc.info.get("name") or "").lower()
            pexe = (proc.info.get("exe") or "").lower()
            if not pname:
                continue
            pstem = pname.replace(".exe", "")
            matched = pname in hint_set
            if not matched and norm_install and pexe and pexe.startswith(norm_install + "\\"):
                matched = True
            if not matched and len(norm_name) >= 4 and norm_name in re.sub(r"[^a-z0-9]", "", pstem):
                matched = True
            if matched:
                matches.append(proc)
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue
    return matches


def open_app(app_query: str) -> dict[str, Any]:
    guard = _require_windows()
    if guard:
        return guard

    resolved, suggestions = _resolve_app(app_query)
    if not resolved:
        # Retry once with a fresh catalog scan in case the app was just installed
        fresh = _collect_installed_apps(force_refresh=True)
        resolved, suggestions = _resolve_app(app_query, fresh)

    if not resolved:
        hint = f" Closest installed apps: {', '.join(suggestions)}." if suggestions else ""
        return {
            "ok": False,
            "verified": False,
            "suggestions": suggestions,
            "error": (
                f'Could not find an installed app matching "{app_query}" across Start Menu, '
                f'Microsoft Store apps, Desktop, Registry, or your drives.{hint}'
            ),
        }

    name = resolved["name"]
    target = resolved["target"]
    kind = resolved["kind"]
    proc_hints = resolved["procs"]
    install_dir = resolved.get("installDir", "")

    try:
        before_pids = {p.pid for p in _is_process_running(proc_hints, name, install_dir)}

        if kind == "uwp":
            # Launch packaged Microsoft Store / UWP / Edge PWA app safely without shell=True
            subprocess.Popen(
                ["explorer.exe", target],
                shell=False,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                close_fds=True,
            )
        elif kind in {"shortcut", "uri"}:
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
            current = _is_process_running(proc_hints, name, install_dir)
            if current and (any(p.pid not in before_pids for p in current) or len(current) > 0):
                started = True
                break
            time.sleep(0.25)

        if started:
            return {
                "ok": True,
                "verified": True,
                "appName": name,
                "source": kind,
                "detail": f"Opened {name} ({target}) and verified it is running.",
            }

        # For UWP / URI apps, explorer/protocol handoff may succeed inside ApplicationFrameHost
        if kind in {"uwp", "uri"}:
            return {
                "ok": True,
                "verified": False,
                "appName": name,
                "source": kind,
                "detail": f"Launched {name} via Windows ({target}). Process handoff could not be matched directly.",
            }

        return {
            "ok": False,
            "verified": False,
            "appName": name,
            "detail": f"Launched {name}, but could not verify its running process within 5s.",
            "error": f"Launch verification timed out for {name}.",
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

    resolved, _suggestions = _resolve_app(app_query)
    name = resolved["name"] if resolved else app_query.strip()
    proc_hints = (
        resolved["procs"]
        if resolved
        else [f"{app_query.strip().lower()}.exe", app_query.strip().lower()]
    )
    install_dir = resolved.get("installDir", "") if resolved else ""

    matches = _is_process_running(proc_hints, name, install_dir)
    if not matches and name != app_query:
        matches = _is_process_running(proc_hints, app_query, install_dir)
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
            remaining = _is_process_running(proc_hints, name, install_dir)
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
