"""Reminders, timers, and scheduled tasks backed by SQLite for Tara Phase 6."""

from __future__ import annotations

import logging
import threading
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

from db import TaraDatabase


def add_timer_seconds(db: TaraDatabase, title: str, seconds: int, kind: str = "timer") -> dict[str, Any]:
    safe_sec = max(1, min(7 * 24 * 3600, int(seconds)))
    due = datetime.now(timezone.utc) + timedelta(seconds=safe_sec)
    res = db.add_reminder(title or f"{safe_sec}s timer", due.isoformat(), kind=kind)
    if res.get("ok"):
        res["detail"] = f"Scheduled {kind} '{res['reminder']['title']}' in {safe_sec}s."
    return res


def add_reminder_at(db: TaraDatabase, title: str, due_at_iso: str, kind: str = "reminder") -> dict[str, Any]:
    try:
        parsed = datetime.fromisoformat(due_at_iso.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        normalized = parsed.astimezone(timezone.utc).isoformat()
    except ValueError:
        return {"ok": False, "error": f"Invalid ISO timestamp: '{due_at_iso}'."}
    res = db.add_reminder(title, normalized, kind=kind)
    if res.get("ok"):
        res["detail"] = f"Reminder '{res['reminder']['title']}' scheduled for {normalized}."
    return res


class ReminderScheduler:
    def __init__(
        self,
        db: TaraDatabase,
        on_due: Callable[[dict[str, Any]], None],
        logger: logging.Logger,
    ) -> None:
        self._db = db
        self._on_due = on_due
        self._logger = logger
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._loop, daemon=True, name="tara-reminders")
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)

    def _loop(self) -> None:
        while not self._stop_event.wait(1.0):
            try:
                now_iso = datetime.now(timezone.utc).isoformat()
                due = self._db.claim_due_reminders(now_iso)
                for item in due:
                    self._logger.info("Reminder due: %s (%s)", item["title"], item["id"])
                    self._on_due(item)
            except Exception as exc:
                self._logger.error("Reminder scheduler error: %s", exc)
