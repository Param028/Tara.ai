"""Tara Python Helper — JSON lines over stdin/stdout (NO network ports).

Protocol:
  Request:  {"id": "<uuid>", "cmd": "<name>", "params": { ... }}
  Response: {"id": "<uuid>", "ok": true|false, ...}
  Control:  {"id": "<uuid>", "cmd": "cancel"} — immediately kills any active winget/subprocess.

All logs go to D:\\TaraData\\logs\\tara-helper.log — never pollute stdout.
"""

from __future__ import annotations

import json
import logging
import subprocess
import sys
import threading
import traceback
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

import app_packs as ap  # noqa: E402
import code_tools as ct  # noqa: E402
from db import TaraDatabase, resolve_data_dir  # noqa: E402
import docs_tools as dt  # noqa: E402
import email_tools as em  # noqa: E402
import files_tools as ft  # noqa: E402
import reminders_tools as rt  # noqa: E402
from skills_manager import SkillsManager  # noqa: E402
import web_tools as web  # noqa: E402
from wake_word import WakeWordManager  # noqa: E402
import windows_control as wc  # noqa: E402
import winget_tools as wg  # noqa: E402

_emit_lock = threading.Lock()
_active_proc_lock = threading.Lock()
_active_proc: subprocess.Popen[str] | None = None
_cancel_event = threading.Event()


def _setup_logging() -> logging.Logger:
    log_dir = resolve_data_dir() / "logs"
    log_dir.mkdir(parents=True, exist_ok=True)
    log_file = log_dir / "tara-helper.log"

    logger = logging.getLogger("tara_helper")
    logger.setLevel(logging.INFO)
    if not logger.handlers:
        handler = logging.FileHandler(log_file, encoding="utf-8")
        formatter = logging.Formatter("[%(asctime)s] [%(levelname)s] %(message)s")
        handler.setFormatter(formatter)
        logger.addHandler(handler)
    return logger


def _emit(payload: dict[str, Any]) -> None:
    line = json.dumps(payload, ensure_ascii=False)
    with _emit_lock:
        sys.stdout.write(line + "\n")
        sys.stdout.flush()


def _register_proc(proc: subprocess.Popen[str] | None) -> None:
    global _active_proc
    with _active_proc_lock:
        _active_proc = proc


def _cancel_active() -> bool:
    _cancel_event.set()
    with _active_proc_lock:
        proc = _active_proc
    if proc is not None and proc.poll() is None:
        try:
            proc.terminate()
            return True
        except Exception:
            try:
                proc.kill()
                return True
            except Exception:
                return False
    return False


def _handle_command(
    cmd: str,
    params: dict[str, Any],
    db: TaraDatabase,
    wake_mgr: WakeWordManager | None = None,
    skills_mgr: SkillsManager | None = None,
) -> dict[str, Any]:
    if cmd == "ping":
        return {"ok": True, "platform": "win32" if wc.IS_WINDOWS else "other", "dataDir": str(db.data_dir)}

    if cmd == "get_metrics":
        return wc.get_system_metrics()

    # Audio & display (Phase 3)
    if cmd == "get_volume":
        return wc.get_volume()

    if cmd == "set_volume":
        level = int(params.get("level", 50))
        res = wc.set_volume(level)
        undo = {"cmd": "set_volume", "params": {"level": res["previousLevel"]}} if res.get("ok") and "previousLevel" in res else None
        res["logEntry"] = db.log_action(
            action=f"Set volume to {level}%",
            category="System",
            tool="set_volume",
            params={"level": level},
            outcome="Done" if res.get("ok") else "Failed",
            detail=res.get("detail") or res.get("error") or "",
            undo_action=undo,
        )
        return res

    if cmd == "set_mute":
        muted = bool(params.get("muted", True))
        res = wc.set_mute(muted)
        undo = {"cmd": "set_mute", "params": {"muted": res["previousMuted"]}} if res.get("ok") and "previousMuted" in res else None
        res["logEntry"] = db.log_action(
            action="Mute audio" if muted else "Unmute audio",
            category="System",
            tool="set_mute",
            params={"muted": muted},
            outcome="Done" if res.get("ok") else "Failed",
            detail=res.get("detail") or res.get("error") or "",
            undo_action=undo,
        )
        return res

    if cmd == "get_brightness":
        return wc.get_brightness()

    if cmd == "set_brightness":
        level = int(params.get("level", 70))
        res = wc.set_brightness(level)
        undo = {"cmd": "set_brightness", "params": {"level": res["previousLevel"]}} if res.get("ok") and "previousLevel" in res else None
        res["logEntry"] = db.log_action(
            action=f"Set brightness to {level}%",
            category="System",
            tool="set_brightness",
            params={"level": level},
            outcome="Done" if res.get("ok") else "Failed",
            detail=res.get("detail") or res.get("error") or "",
            undo_action=undo,
        )
        return res

    if cmd == "list_apps":
        return wc.list_installed_apps()

    if cmd == "open_app":
        app_name = str(params.get("app", "")).strip()
        if not app_name:
            return {"ok": False, "error": "Missing app name."}
        res = wc.open_app(app_name)
        res["logEntry"] = db.log_action(
            action=f"Open {res.get('appName', app_name)}",
            category="System",
            tool="open_app",
            params={"app": app_name},
            outcome="Done" if res.get("ok") else "Failed",
            detail=res.get("detail") or res.get("error") or "",
            undo_action={"cmd": "close_app", "params": {"app": res.get("appName", app_name)}} if res.get("ok") else None,
        )
        return res

    if cmd == "close_app":
        app_name = str(params.get("app", "")).strip()
        confirmed = bool(params.get("confirmed", False))
        if not app_name:
            return {"ok": False, "error": "Missing app name."}
        res = wc.close_app(app_name, confirmed=confirmed)
        if not res.get("requiresConfirm"):
            res["logEntry"] = db.log_action(
                action=f"Close {res.get('appName', app_name)}",
                category="System",
                tool="close_app",
                params={"app": app_name, "confirmed": confirmed},
                outcome="Done" if res.get("ok") else "Failed",
                detail=res.get("detail") or res.get("error") or "",
            )
        return res

    # Files (Phase 4)
    if cmd == "search_files":
        res = ft.search_files(str(params.get("query", "")), params.get("root"))
        res["logEntry"] = db.log_action(
            action=f"Search files: {params.get('query', '')}",
            category="System",
            tool="search_files",
            params={"query": str(params.get("query", ""))},
            outcome="Done" if res.get("ok") else "Failed",
            detail=res.get("detail") or res.get("error") or "",
        )
        return res

    if cmd == "read_file":
        res = ft.read_file(str(params.get("path", "")))
        res["logEntry"] = db.log_action(
            action=f"Read file: {params.get('path', '')}",
            category="System",
            tool="read_file",
            params={"path": str(params.get("path", ""))},
            outcome="Done" if res.get("ok") else "Failed",
            detail=res.get("detail") or res.get("error") or "",
        )
        return res

    if cmd == "create_file":
        res = ft.create_file(
            str(params.get("path", "")),
            str(params.get("content", "")),
            confirmed=bool(params.get("confirmed", False)),
        )
        if not res.get("requiresConfirm"):
            res["logEntry"] = db.log_action(
                action=f"Create file: {params.get('path', '')}",
                category="System",
                tool="create_file",
                params={"path": str(params.get("path", ""))},
                outcome="Done" if res.get("ok") else "Failed",
                detail=res.get("detail") or res.get("error") or "",
            )
        return res

    if cmd == "rename_file":
        res = ft.rename_file(
            str(params.get("path", "")),
            str(params.get("newName", "")),
            confirmed=bool(params.get("confirmed", False)),
        )
        if not res.get("requiresConfirm"):
            res["logEntry"] = db.log_action(
                action=f"Rename file: {params.get('path', '')}",
                category="System",
                tool="rename_file",
                params={"path": str(params.get("path", "")), "newName": str(params.get("newName", ""))},
                outcome="Done" if res.get("ok") else "Failed",
                detail=res.get("detail") or res.get("error") or "",
                undo_action=res.get("undoAction"),
            )
        return res

    if cmd == "move_file":
        res = ft.move_file(
            str(params.get("src", "")),
            str(params.get("dest", "")),
            confirmed=bool(params.get("confirmed", False)),
        )
        if not res.get("requiresConfirm"):
            res["logEntry"] = db.log_action(
                action=f"Move file: {params.get('src', '')}",
                category="System",
                tool="move_file",
                params={"src": str(params.get("src", "")), "dest": str(params.get("dest", ""))},
                outcome="Done" if res.get("ok") else "Failed",
                detail=res.get("detail") or res.get("error") or "",
                undo_action=res.get("undoAction"),
            )
        return res

    if cmd == "copy_file":
        res = ft.copy_file(
            str(params.get("src", "")),
            str(params.get("dest", "")),
            confirmed=bool(params.get("confirmed", False)),
        )
        if not res.get("requiresConfirm"):
            res["logEntry"] = db.log_action(
                action=f"Copy file: {params.get('src', '')}",
                category="System",
                tool="copy_file",
                params={"src": str(params.get("src", "")), "dest": str(params.get("dest", ""))},
                outcome="Done" if res.get("ok") else "Failed",
                detail=res.get("detail") or res.get("error") or "",
            )
        return res

    if cmd == "delete_file":
        res = ft.delete_file_to_bin(
            str(params.get("path", "")),
            confirmed=bool(params.get("confirmed", False)),
        )
        if not res.get("requiresConfirm"):
            res["logEntry"] = db.log_action(
                action=f"Delete to Recycle Bin: {params.get('path', '')}",
                category="Safety",
                tool="delete_file",
                params={"path": str(params.get("path", ""))},
                outcome="Done" if res.get("ok") else "Failed",
                detail=res.get("detail") or res.get("error") or "",
            )
        return res

    # Winget (Phase 4)
    if cmd == "winget_search":
        _cancel_event.clear()
        return wg.winget_search(str(params.get("query", "")), _register_proc, _cancel_event)

    if cmd == "winget_info":
        _cancel_event.clear()
        return wg.winget_info(str(params.get("id", "")), _register_proc, _cancel_event)

    if cmd == "winget_install":
        _cancel_event.clear()
        pkg_id = str(params.get("id", ""))
        confirmed = bool(params.get("confirmed", False))
        res = wg.winget_install(pkg_id, confirmed, _register_proc, _cancel_event)
        if not res.get("requiresConfirm"):
            res["logEntry"] = db.log_action(
                action=f"Install package: {pkg_id}",
                category="System",
                tool="winget_install",
                params={"id": pkg_id},
                outcome="Cancelled" if res.get("cancelled") else ("Done" if res.get("ok") else "Failed"),
                detail=res.get("detail") or res.get("error") or "",
            )
        return res

    if cmd == "winget_uninstall":
        _cancel_event.clear()
        pkg_id = str(params.get("id", ""))
        confirmed = bool(params.get("confirmed", False))
        res = wg.winget_uninstall(pkg_id, confirmed, _register_proc, _cancel_event)
        if not res.get("requiresConfirm"):
            res["logEntry"] = db.log_action(
                action=f"Uninstall package: {pkg_id}",
                category="System",
                tool="winget_uninstall",
                params={"id": pkg_id},
                outcome="Cancelled" if res.get("cancelled") else ("Done" if res.get("ok") else "Failed"),
                detail=res.get("detail") or res.get("error") or "",
            )
        return res

    # Web (Phase 4)
    if cmd == "open_url":
        res = web.open_url(str(params.get("url", "")))
        res["logEntry"] = db.log_action(
            action=f"Open URL: {params.get('url', '')}",
            category="System",
            tool="open_url",
            params={"url": str(params.get("url", ""))},
            outcome="Done" if res.get("ok") else "Failed",
            detail=res.get("detail") or res.get("error") or "",
        )
        return res

    if cmd == "search_web":
        res = web.search_web(str(params.get("query", "")), open_in_browser=bool(params.get("open", True)))
        res["logEntry"] = db.log_action(
            action=f"Search web: {params.get('query', '')}",
            category="System",
            tool="search_web",
            params={"query": str(params.get("query", ""))},
            outcome="Done" if res.get("ok") else "Failed",
            detail=res.get("detail") or res.get("error") or "",
        )
        return res

    if cmd == "read_webpage":
        res = web.read_webpage(str(params.get("url", "")))
        res["logEntry"] = db.log_action(
            action=f"Read webpage: {params.get('url', '')}",
            category="System",
            tool="read_webpage",
            params={"url": str(params.get("url", ""))},
            outcome="Done" if res.get("ok") else "Failed",
            detail=res.get("detail") or res.get("error") or "",
        )
        return res

    # Logs & Undo
    if cmd == "log_action":
        entry = db.log_action(
            action=str(params.get("action", "Action")),
            category=str(params.get("category", "System")),
            tool=str(params.get("tool", "manual")),
            params=params.get("params") if isinstance(params.get("params"), dict) else {},
            outcome=str(params.get("outcome", "Done")),
            detail=str(params.get("detail", "")),
        )
        return {"ok": True, "logEntry": entry}

    if cmd == "get_logs":
        limit = int(params.get("limit", 200))
        return {"ok": True, "logs": db.get_logs(limit=limit)}

    if cmd == "undo_action":
        log_id = str(params.get("logId", "")).strip()
        if not log_id:
            return {"ok": False, "error": "Missing logId."}
        undo_spec = db.get_undo_action(log_id)
        if not undo_spec:
            return {"ok": False, "error": "This action cannot be undone or was already undone."}
        undo_cmd = str(undo_spec.get("cmd", ""))
        undo_params = undo_spec.get("params") if isinstance(undo_spec.get("params"), dict) else {}
        if undo_cmd not in {"set_volume", "set_mute", "set_brightness", "close_app", "rename_file", "move_file"}:
            return {"ok": False, "error": f"Unsupported undo command: {undo_cmd}"}
        res = _handle_command(undo_cmd, undo_params, db)
        if res.get("ok"):
            db.mark_undone(log_id)
            res["undoneLogId"] = log_id
        return res

    # Wake word (Phase 5)
    if cmd == "wake_word_status":
        if wake_mgr is None:
            return {"ok": False, "error": "Wake word manager not initialized."}
        return wake_mgr.status()

    if cmd == "wake_word_start":
        if wake_mgr is None:
            return {"ok": False, "error": "Wake word manager not initialized."}
        return wake_mgr.start()

    if cmd == "wake_word_stop":
        if wake_mgr is None:
            return {"ok": False, "error": "Wake word manager not initialized."}
        return wake_mgr.stop()

    # Documents (Phase 6)
    if cmd == "create_document":
        res = dt.create_document(
            raw_path=str(params.get("path", "")),
            title=str(params.get("title", "")),
            content=str(params.get("content", "")),
            doc_format=str(params.get("format", "txt")),
            confirmed=bool(params.get("confirmed", False)),
        )
        if not res.get("requiresConfirm"):
            res["logEntry"] = db.log_action(
                action=f"Create {str(params.get('format', 'txt')).upper()} doc: {params.get('path', '')}",
                category="System",
                tool="create_document",
                params={"path": str(params.get("path", "")), "format": str(params.get("format", "txt"))},
                outcome="Done" if res.get("ok") else "Failed",
                detail=res.get("detail") or res.get("error") or "",
            )
        return res

    # Code runner (Phase 6)
    if cmd == "write_project_file":
        res = ct.write_project_file(
            project=str(params.get("project", "")),
            rel_path=str(params.get("path", "")),
            content=str(params.get("content", "")),
            confirmed=bool(params.get("confirmed", False)),
        )
        if not res.get("requiresConfirm"):
            res["logEntry"] = db.log_action(
                action=f"Write code: {params.get('project', '')}/{params.get('path', '')}",
                category="System",
                tool="write_project_file",
                params={"project": str(params.get("project", "")), "path": str(params.get("path", ""))},
                outcome="Done" if res.get("ok") else "Failed",
                detail=res.get("detail") or res.get("error") or "",
            )
        return res

    if cmd == "run_project_code":
        _cancel_event.clear()
        project = str(params.get("project", ""))
        entry_file = str(params.get("entryFile", ""))
        confirmed = bool(params.get("confirmed", False))
        timeout_sec = max(1, min(120, int(params.get("timeoutSec", 30))))
        res = ct.run_project_code(
            project=project,
            entry_file=entry_file,
            confirmed=confirmed,
            register_proc=_register_proc,
            cancel_event=_cancel_event,
            timeout_sec=timeout_sec,
        )
        if not res.get("requiresConfirm"):
            res["logEntry"] = db.log_action(
                action=f"Run code: {project}/{entry_file}",
                category="Safety",
                tool="run_project_code",
                params={"project": project, "entryFile": entry_file},
                outcome="Cancelled" if res.get("cancelled") else ("Done" if res.get("ok") else "Failed"),
                detail=res.get("detail") or res.get("error") or "",
            )
        return res

    # Email (Phase 6)
    if cmd == "draft_email":
        res = em.draft_email(
            db,
            recipient=str(params.get("to", "")),
            subject=str(params.get("subject", "")),
            body=str(params.get("body", "")),
        )
        res["logEntry"] = db.log_action(
            action=f"Draft email to {params.get('to', '')}",
            category="System",
            tool="draft_email",
            params={"to": str(params.get("to", "")), "subject": str(params.get("subject", ""))},
            outcome="Done" if res.get("ok") else "Failed",
            detail=res.get("detail") or res.get("error") or "",
        )
        return res

    if cmd == "send_email":
        draft_id = str(params.get("draftId", ""))
        confirmed = bool(params.get("confirmed", False))
        res = em.send_email_draft(db, draft_id=draft_id, confirmed=confirmed)
        if not res.get("requiresConfirm"):
            res["logEntry"] = db.log_action(
                action=f"Send email draft: {draft_id}",
                category="Safety",
                tool="send_email",
                params={"draftId": draft_id},
                outcome="Done" if res.get("ok") else "Failed",
                detail=res.get("detail") or res.get("error") or "",
            )
        return res

    # Reminders & timers (Phase 6)
    if cmd == "add_timer":
        title = str(params.get("title", "")).strip()
        seconds = int(params.get("seconds", 60))
        res = rt.add_timer_seconds(db, title=title, seconds=seconds, kind="timer")
        res["logEntry"] = db.log_action(
            action=f"Set timer: {title or f'{seconds}s'}",
            category="System",
            tool="add_timer",
            params={"seconds": seconds, "title": title},
            outcome="Done" if res.get("ok") else "Failed",
            detail=res.get("detail") or res.get("error") or "",
        )
        return res

    if cmd == "add_reminder":
        title = str(params.get("title", "")).strip()
        due_at = str(params.get("dueAt", "")).strip()
        seconds = params.get("seconds")
        if due_at:
            res = rt.add_reminder_at(db, title=title, due_at_iso=due_at, kind="reminder")
        elif seconds is not None:
            res = rt.add_timer_seconds(db, title=title, seconds=int(seconds), kind="reminder")
        else:
            res = {"ok": False, "error": "Provide either 'dueAt' (ISO timestamp) or 'seconds'."}
        res["logEntry"] = db.log_action(
            action=f"Add reminder: {title}",
            category="System",
            tool="add_reminder",
            params={"title": title, "dueAt": due_at, "seconds": seconds},
            outcome="Done" if res.get("ok") else "Failed",
            detail=res.get("detail") or res.get("error") or "",
        )
        return res

    if cmd == "list_reminders":
        include_done = bool(params.get("includeDone", False))
        return {"ok": True, "reminders": db.list_reminders(include_done=include_done)}

    if cmd == "cancel_reminder":
        rem_id = str(params.get("id", "")).strip()
        res = db.cancel_reminder(rem_id)
        if res.get("ok"):
            res["detail"] = f"Cancelled reminder {rem_id}."
            res["logEntry"] = db.log_action(
                action=f"Cancel reminder: {rem_id}",
                category="System",
                tool="cancel_reminder",
                params={"id": rem_id},
                outcome="Done",
                detail=res["detail"],
            )
        return res

    # Memory (Phase 6)
    if cmd == "add_memory":
        content = str(params.get("content", ""))
        category = str(params.get("category", "fact"))
        res = db.add_memory(content=content, category=category)
        if res.get("ok"):
            res["detail"] = f"Remembered ({res['memory']['category']}): {res['memory']['content'][:80]}"
            res["logEntry"] = db.log_action(
                action=f"Save memory ({res['memory']['category']})",
                category="System",
                tool="add_memory",
                params={"category": res["memory"]["category"]},
                outcome="Done",
                detail=res["memory"]["content"][:120],
            )
        return res

    if cmd == "list_memories":
        limit = int(params.get("limit", 200))
        return {"ok": True, "memories": db.list_memories(limit=limit)}

    if cmd == "update_memory":
        mem_id = str(params.get("id", "")).strip()
        content = str(params.get("content", ""))
        category = str(params["category"]) if params.get("category") is not None else None
        return db.update_memory(mem_id=mem_id, content=content, category=category)

    if cmd == "delete_memory":
        mem_id = str(params.get("id", "")).strip()
        return db.delete_memory(mem_id=mem_id)

    if cmd == "search_memories":
        query = str(params.get("query", ""))
        limit = int(params.get("limit", 5))
        return {"ok": True, "memories": db.search_relevant_memories(query=query, limit=limit)}

    if cmd == "export_memories":
        res = db.export_memories_json()
        res["detail"] = f"Exported {res.get('count', 0)} memory entry/entries to {res.get('path', '')}."
        return res

    if cmd == "backup_database":
        res = db.backup_database()
        if res.get("ok"):
            res["detail"] = f"Database backup saved to {res['path']} ({res['sizeBytes']} bytes)."
            res["logEntry"] = db.log_action(
                action="Backup SQLite database",
                category="System",
                tool="backup_database",
                params={"path": res["path"]},
                outcome="Done",
                detail=res["detail"],
            )
        return res

    # App Packs (Phase 7)
    if cmd == "inspect_app_packs":
        return ap.inspect_all_app_packs()

    if cmd == "app_pack_action":
        pack = str(params.get("pack", "")).strip()
        action = str(params.get("action", "status")).strip()
        action_params = params.get("params") if isinstance(params.get("params"), dict) else {}
        if "confirmed" in params:
            action_params = {**action_params, "confirmed": bool(params.get("confirmed", False))}
        res = ap.dispatch_app_pack(pack, action, action_params)
        if not res.get("requiresConfirm") and action != "status":
            res["logEntry"] = db.log_action(
                action=f"App pack {pack}.{action}",
                category="System",
                tool=f"app_pack_{pack}",
                params={"pack": pack, "action": action},
                outcome="Done" if res.get("ok") else "Failed",
                detail=res.get("detail") or res.get("error") or "",
            )
        return res

    # New Skills (Phase 7)
    if cmd == "list_skills":
        if skills_mgr is None:
            return {"ok": False, "error": "Skills manager not initialized."}
        return skills_mgr.list_skills()

    if cmd == "stage_skill":
        if skills_mgr is None:
            return {"ok": False, "error": "Skills manager not initialized."}
        res = skills_mgr.stage_skill(
            name=str(params.get("name", "")),
            description=str(params.get("description", "")),
            code=str(params.get("code", "")),
            test_code=str(params.get("testCode", "")),
        )
        res["logEntry"] = db.log_action(
            action=f"Stage skill: {params.get('name', '')}",
            category="System",
            tool="stage_skill",
            params={"name": str(params.get("name", ""))},
            outcome="Done" if res.get("ok") else "Failed",
            detail=res.get("detail") or res.get("error") or "",
        )
        return res

    if cmd == "approve_skill":
        if skills_mgr is None:
            return {"ok": False, "error": "Skills manager not initialized."}
        name = str(params.get("name", ""))
        confirmed = bool(params.get("confirmed", False))
        res = skills_mgr.approve_skill(name=name, confirmed=confirmed)
        if not res.get("requiresConfirm"):
            res["logEntry"] = db.log_action(
                action=f"Approve skill: {name}",
                category="Safety",
                tool="approve_skill",
                params={"name": name},
                outcome="Done" if res.get("ok") else "Failed",
                detail=res.get("detail") or res.get("error") or "",
            )
        return res

    if cmd == "delete_skill":
        if skills_mgr is None:
            return {"ok": False, "error": "Skills manager not initialized."}
        name = str(params.get("name", ""))
        res = skills_mgr.delete_skill(name=name)
        if res.get("ok"):
            res["logEntry"] = db.log_action(
                action=f"Delete skill: {name}",
                category="Safety",
                tool="delete_skill",
                params={"name": name},
                outcome="Done",
                detail=res.get("detail") or "",
            )
        return res

    if cmd == "run_skill":
        if skills_mgr is None:
            return {"ok": False, "error": "Skills manager not initialized."}
        _cancel_event.clear()
        name = str(params.get("name", ""))
        confirmed = bool(params.get("confirmed", False))
        payload = params.get("payload") if isinstance(params.get("payload"), dict) else {}
        res = skills_mgr.run_skill(
            name=name,
            payload=payload,
            confirmed=confirmed,
            register_proc=_register_proc,
            cancel_event=_cancel_event,
        )
        if not res.get("requiresConfirm"):
            res["logEntry"] = db.log_action(
                action=f"Run skill: {name}",
                category="Safety",
                tool="run_skill",
                params={"name": name},
                outcome="Cancelled" if res.get("cancelled") else ("Done" if res.get("ok") else "Failed"),
                detail=res.get("detail") or res.get("error") or "",
            )
        return res

    return {"ok": False, "error": f"Unknown helper command: {cmd}"}


def _dispatch_worker(
    req_id: str,
    cmd: str,
    params: dict[str, Any],
    db: TaraDatabase,
    logger: logging.Logger,
    wake_mgr: WakeWordManager | None = None,
    skills_mgr: SkillsManager | None = None,
) -> None:
    try:
        result = _handle_command(cmd, params, db, wake_mgr, skills_mgr)
        result["id"] = req_id
        _emit(result)
    except Exception as exc:
        logger.error("Error handling request id=%s cmd=%s: %s\n%s", req_id, cmd, exc, traceback.format_exc())
        _emit({"id": req_id, "ok": False, "error": f"{type(exc).__name__}: {exc}"})


def main() -> None:
    logger = _setup_logging()
    db = TaraDatabase()
    skills_mgr = SkillsManager(db.data_dir)
    wake_mgr = WakeWordManager(
        on_detected=lambda score, name: _emit(
            {"event": "wake_word", "model": name, "score": round(score, 4)}
        ),
        logger=logger,
    )
    reminder_scheduler = rt.ReminderScheduler(
        db=db,
        on_due=lambda item: _emit({"event": "reminder_due", **item}),
        logger=logger,
    )
    reminder_scheduler.start()
    logger.info("Tara Python helper started (Phase 7, dataDir=%s)", db.data_dir)

    try:
        if hasattr(sys.stdin, "reconfigure"):
            sys.stdin.reconfigure(encoding="utf-8")
        if hasattr(sys.stdout, "reconfigure"):
            sys.stdout.reconfigure(encoding="utf-8")

        for raw_line in sys.stdin:
            line = raw_line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
                req_id = str(msg.get("id", ""))
                cmd = str(msg.get("cmd", "")).strip()
                params = msg.get("params") if isinstance(msg.get("params"), dict) else {}

                if cmd == "cancel":
                    killed = _cancel_active()
                    _emit({"id": req_id, "ok": True, "cancelled": True, "killedProcess": killed})
                    continue

                # Run long/cancellable tools on a daemon thread so stdin stays live for cancel!
                if cmd in {
                    "winget_search",
                    "winget_info",
                    "winget_install",
                    "winget_uninstall",
                    "read_webpage",
                    "search_files",
                    "run_project_code",
                    "stage_skill",
                    "run_skill",
                }:
                    t = threading.Thread(
                        target=_dispatch_worker,
                        args=(req_id, cmd, params, db, logger, wake_mgr, skills_mgr),
                        daemon=True,
                    )
                    t.start()
                else:
                    _dispatch_worker(req_id, cmd, params, db, logger, wake_mgr, skills_mgr)
            except Exception as exc:
                logger.error("Malformed JSON line: %s", exc)
                _emit({"id": "", "ok": False, "error": f"{type(exc).__name__}: {exc}"})
    finally:
        reminder_scheduler.stop()
        wake_mgr.stop()
        _cancel_active()
        db.close()
        logger.info("Tara Python helper stopped cleanly.")


if __name__ == "__main__":
    main()
