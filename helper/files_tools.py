"""Safe filesystem operations for Tara Phase 4.

Policy (Spec §3 & §7):
- Default workspace is D:\\TaraData\\workspace (or <dataDir>/workspace).
- Other drives are allowed ONLY when explicitly named in the path.
- Protected Windows system folders are strictly blocked.
- Deletes ALWAYS go to the Recycle Bin via send2trash (never permanent unlink).
- File contents returned from read_file are flagged as untrusted data.
"""

from __future__ import annotations

import os
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from db import resolve_data_dir

MAX_READ_BYTES = 256 * 1024
MAX_SEARCH_RESULTS = 60

BLOCKED_PATH_TOKENS = (
    r"\windows\system32",
    r"\windows\syswow64",
    r"\windows\winsxs",
    r"\program files\windowsapps",
    r"\$recycle.bin",
    r"\system volume information",
    "/etc/",
    "/usr/bin",
    "/bin/",
    "/sbin/",
)

SKIP_SEARCH_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "__pycache__",
    "$RECYCLE.BIN",
    "System Volume Information",
}


def get_workspace_dir() -> Path:
    ws = resolve_data_dir() / "workspace"
    ws.mkdir(parents=True, exist_ok=True)
    return ws


def _is_blocked_path(resolved: Path) -> bool:
    norm = str(resolved).lower().replace("/", "\\")
    if os.name == "nt":
        if norm == "c:\\windows" or norm.startswith("c:\\windows\\"):
            return True
    else:
        norm = str(resolved).lower()
    return any(tok in norm for tok in BLOCKED_PATH_TOKENS)


def resolve_user_path(raw_path: str) -> tuple[Path | None, str | None]:
    cleaned = raw_path.strip().strip('"').strip("'")
    if not cleaned:
        return None, "Path cannot be empty."

    p = Path(cleaned)
    ws = get_workspace_dir().resolve()
    if p.is_absolute():
        resolved = p.resolve()
    else:
        # Confinement check for relative paths inside default workspace
        resolved = (ws / p).resolve()
        if resolved != ws and not str(resolved).startswith(str(ws) + os.sep):
            return None, "Relative paths must stay inside the Tara workspace on D:."

    if _is_blocked_path(resolved):
        return None, f"Blocked protected system path: {resolved}"

    return resolved, None


def search_files(query: str, root_path: str | None = None) -> dict[str, Any]:
    needle = query.strip().lower()
    if not needle:
        return {"ok": False, "error": "Search query cannot be empty."}

    if root_path and root_path.strip():
        root, err = resolve_user_path(root_path)
        if err or not root:
            return {"ok": False, "error": err or "Invalid search directory."}
    else:
        root = get_workspace_dir()

    if not root.exists() or not root.is_dir():
        return {"ok": False, "error": f"Directory does not exist: {root}"}

    results: list[dict[str, Any]] = []
    try:
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if d not in SKIP_SEARCH_DIRS]
            base = Path(dirpath)
            if _is_blocked_path(base):
                dirnames[:] = []
                continue
            for name in filenames + dirnames:
                if needle in name.lower():
                    full = base / name
                    try:
                        st = full.stat()
                        results.append(
                            {
                                "name": name,
                                "path": str(full),
                                "isDir": full.is_dir(),
                                "sizeBytes": st.st_size if full.is_file() else 0,
                                "modifiedAt": datetime.fromtimestamp(
                                    st.st_mtime, tz=timezone.utc
                                ).isoformat(),
                            }
                        )
                    except OSError:
                        continue
                    if len(results) >= MAX_SEARCH_RESULTS:
                        return {
                            "ok": True,
                            "verified": True,
                            "root": str(root),
                            "results": results,
                            "truncated": True,
                            "detail": f"Found {len(results)}+ matches for '{query}' in {root}.",
                        }
        return {
            "ok": True,
            "verified": True,
            "root": str(root),
            "results": results,
            "truncated": False,
            "detail": f"Found {len(results)} match(es) for '{query}' in {root}.",
        }
    except Exception as exc:
        return {"ok": False, "error": f"File search failed: {exc}"}


def read_file(raw_path: str) -> dict[str, Any]:
    path, err = resolve_user_path(raw_path)
    if err or not path:
        return {"ok": False, "error": err or "Invalid path."}
    if not path.exists() or not path.is_file():
        return {"ok": False, "error": f"File not found: {path}"}

    try:
        size = path.stat().st_size
        raw = path.read_bytes()[:MAX_READ_BYTES]
        text = raw.decode("utf-8", errors="replace")
        truncated = size > MAX_READ_BYTES
        return {
            "ok": True,
            "verified": True,
            "path": str(path),
            "sizeBytes": size,
            "truncated": truncated,
            "untrustedData": True,
            "content": text,
            "detail": f"Read {len(raw)} bytes from {path.name}{' (truncated)' if truncated else ''}.",
        }
    except Exception as exc:
        return {"ok": False, "error": f"Failed to read {path}: {exc}"}


def create_file(raw_path: str, content: str, confirmed: bool = False) -> dict[str, Any]:
    path, err = resolve_user_path(raw_path)
    if err or not path:
        return {"ok": False, "error": err or "Invalid path."}

    if path.exists() and not confirmed:
        return {
            "ok": False,
            "requiresConfirm": True,
            "confirmTool": "overwrite_file",
            "target": str(path),
            "error": f"File already exists at {path}. Confirm before overwriting.",
        }

    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        encoded = content.encode("utf-8")
        path.write_bytes(encoded)
        verified = path.exists() and path.stat().st_size == len(encoded)
        return {
            "ok": verified,
            "verified": verified,
            "path": str(path),
            "sizeBytes": len(encoded),
            "detail": f"Created {path} ({len(encoded)} bytes).",
            "error": None if verified else f"Write verification failed for {path}.",
        }
    except Exception as exc:
        return {"ok": False, "error": f"Failed to create {path}: {exc}"}


def rename_file(raw_src: str, new_name: str, confirmed: bool = False) -> dict[str, Any]:
    src, err = resolve_user_path(raw_src)
    if err or not src:
        return {"ok": False, "error": err or "Invalid source path."}
    if not src.exists():
        return {"ok": False, "error": f"Source not found: {src}"}

    clean_name = new_name.strip().strip('"').strip("'")
    if not clean_name or os.sep in clean_name or "/" in clean_name or clean_name in {".", ".."}:
        return {"ok": False, "error": "New name must be a plain filename without path separators."}

    dest = (src.parent / clean_name).resolve()
    if _is_blocked_path(dest):
        return {"ok": False, "error": f"Blocked destination path: {dest}"}
    if dest.exists() and not confirmed:
        return {
            "ok": False,
            "requiresConfirm": True,
            "confirmTool": "overwrite_file",
            "target": str(dest),
            "error": f"Target already exists: {dest}. Confirm before replacing.",
        }

    try:
        src.rename(dest)
        verified = (not src.exists()) and dest.exists()
        return {
            "ok": verified,
            "verified": verified,
            "source": str(src),
            "target": str(dest),
            "detail": f"Renamed {src.name} to {dest.name}.",
            "undoAction": {"cmd": "rename_file", "params": {"path": str(dest), "newName": src.name, "confirmed": True}}
            if verified
            else None,
            "error": None if verified else "Rename verification failed.",
        }
    except Exception as exc:
        return {"ok": False, "error": f"Failed to rename {src}: {exc}"}


def move_file(raw_src: str, raw_dest: str, confirmed: bool = False) -> dict[str, Any]:
    if not confirmed:
        src_preview, err = resolve_user_path(raw_src)
        if err or not src_preview:
            return {"ok": False, "error": err or "Invalid source path."}
        dest_preview, derr = resolve_user_path(raw_dest)
        if derr or not dest_preview:
            return {"ok": False, "error": derr or "Invalid destination path."}
        return {
            "ok": False,
            "requiresConfirm": True,
            "confirmTool": "move_file",
            "target": f"{src_preview} -> {dest_preview}",
            "error": f"Confirm moving {src_preview} to {dest_preview}.",
        }

    src, err = resolve_user_path(raw_src)
    if err or not src:
        return {"ok": False, "error": err or "Invalid source path."}
    dest, derr = resolve_user_path(raw_dest)
    if derr or not dest:
        return {"ok": False, "error": derr or "Invalid destination path."}
    if not src.exists():
        return {"ok": False, "error": f"Source not found: {src}"}

    try:
        dest.parent.mkdir(parents=True, exist_ok=True)
        final_dest = Path(shutil.move(str(src), str(dest))).resolve()
        verified = (not src.exists()) and final_dest.exists()
        return {
            "ok": verified,
            "verified": verified,
            "source": str(src),
            "target": str(final_dest),
            "detail": f"Moved {src} to {final_dest}.",
            "undoAction": {"cmd": "move_file", "params": {"src": str(final_dest), "dest": str(src), "confirmed": True}}
            if verified
            else None,
            "error": None if verified else "Move verification failed.",
        }
    except Exception as exc:
        return {"ok": False, "error": f"Failed to move {src}: {exc}"}


def copy_file(raw_src: str, raw_dest: str, confirmed: bool = False) -> dict[str, Any]:
    src, err = resolve_user_path(raw_src)
    if err or not src:
        return {"ok": False, "error": err or "Invalid source path."}
    dest, derr = resolve_user_path(raw_dest)
    if derr or not dest:
        return {"ok": False, "error": derr or "Invalid destination path."}
    if not src.exists():
        return {"ok": False, "error": f"Source not found: {src}"}

    target_file = dest / src.name if dest.exists() and dest.is_dir() else dest
    if target_file.exists() and not confirmed:
        return {
            "ok": False,
            "requiresConfirm": True,
            "confirmTool": "overwrite_file",
            "target": str(target_file),
            "error": f"Destination already exists: {target_file}. Confirm before overwriting.",
        }

    try:
        target_file.parent.mkdir(parents=True, exist_ok=True)
        if src.is_dir():
            shutil.copytree(src, target_file, dirs_exist_ok=confirmed)
            verified = target_file.exists() and target_file.is_dir()
        else:
            shutil.copy2(src, target_file)
            verified = target_file.exists() and target_file.stat().st_size == src.stat().st_size
        return {
            "ok": verified,
            "verified": verified,
            "source": str(src),
            "target": str(target_file),
            "detail": f"Copied {src} to {target_file}.",
            "error": None if verified else "Copy verification failed.",
        }
    except Exception as exc:
        return {"ok": False, "error": f"Failed to copy {src}: {exc}"}


def delete_file_to_bin(raw_path: str, confirmed: bool = False) -> dict[str, Any]:
    path, err = resolve_user_path(raw_path)
    if err or not path:
        return {"ok": False, "error": err or "Invalid path."}

    if not confirmed:
        return {
            "ok": False,
            "requiresConfirm": True,
            "confirmTool": "delete_file",
            "target": str(path),
            "error": f"Confirm moving {path} to the Recycle Bin.",
        }

    if not path.exists():
        return {"ok": False, "error": f"File or folder not found: {path}"}

    try:
        from send2trash import send2trash

        send2trash(str(path))
        verified = not path.exists()
        return {
            "ok": verified,
            "verified": verified,
            "path": str(path),
            "detail": f"Moved {path} to the Recycle Bin.",
            "error": None if verified else f"Path still exists after Recycle Bin move: {path}",
        }
    except Exception as exc:
        return {"ok": False, "error": f"Failed to move {path} to Recycle Bin: {exc}"}
