# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller --onedir spec for the Tara Python helper (tara-helper.exe).

Build on Windows from helper/:
    .venv\\Scripts\\pyinstaller.exe --noconfirm --clean tara_helper.spec

Notes:
- --onedir starts faster and triggers fewer antivirus false positives than --onefile.
- console=True is required so stdin/stdout JSON-lines pipes work; Electron spawns
  the executable with windowsHide=True so no console window flashes on screen.
- upx=False reduces Windows Defender false positives on unsigned personal builds.
"""

from pathlib import Path
from PyInstaller.utils.hooks import collect_data_files, collect_submodules

spec_dir = Path(SPECPATH).resolve()

datas = []
for pkg_name in ("docx", "reportlab", "pycaw", "screen_brightness_control"):
    try:
        datas += collect_data_files(pkg_name, include_py_files=False)
    except Exception:
        pass

hiddenimports = [
    # Local helper modules
    "app_packs",
    "code_tools",
    "db",
    "docs_tools",
    "email_tools",
    "files_tools",
    "reminders_tools",
    "skills_manager",
    "wake_word",
    "web_tools",
    "windows_control",
    "winget_tools",
    # Stdlib modules imported dynamically or conditionally
    "sqlite3",
    "smtplib",
    "email.message",
    # Pinned Windows & runtime dependencies
    "pycaw",
    "pycaw.pycaw",
    "comtypes",
    "comtypes.client",
    "screen_brightness_control",
    "psutil",
    "win32api",
    "win32con",
    "win32gui",
    "win32process",
    "pywintypes",
    "pythoncom",
    "send2trash",
    "httpx",
    "bs4",
    "docx",
    "reportlab",
    "pywinauto",
]

for pkg_name in ("comtypes", "pywinauto", "screen_brightness_control"):
    try:
        hiddenimports += collect_submodules(pkg_name)
    except Exception:
        pass

a = Analysis(
    [str(spec_dir / "main.py")],
    pathex=[str(spec_dir)],
    binaries=[],
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["tkinter", "matplotlib", "pytest", "IPython", "notebook"],
    noarchive=False,
    optimize=0,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="tara-helper",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="tara-helper",
)
