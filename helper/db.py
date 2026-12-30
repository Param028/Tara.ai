"""SQLite storage layer for Tara action logs, Phase 6 memory, email drafts, and reminders."""

from __future__ import annotations

import json
import os
import re
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


PREFERRED_DATA_DIR = Path(r"D:\TaraData")

# Reject storing secrets, passwords, API keys, OTPs, CVVs, or card numbers in Memory.
SECRET_PATTERNS = (
    re.compile(r"\b(password|passwd|pwd|passphrase|secret\s*key|api\s*key|private\s*key|access\s*token|auth\s*token|cvv|cvc|otp|pin\s*code|bank\s*pin|upi\s*pin)\b", re.IGNORECASE),
    re.compile(r"\bAIza[0-9A-Za-z\-_]{20,}\b"),
    re.compile(r"\bsk-[0-9A-Za-z\-_]{20,}\b"),
    re.compile(r"\b(?:\d[ -]*?){13,19}\b"),
)

STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "have", "what", "when",
    "where", "which", "your", "about", "into", "will", "would", "could", "should",
    "tara", "boss", "please", "tell", "show", "give", "make", "need", "want",
}


def contains_sensitive_secret(text: str) -> str | None:
    for pat in SECRET_PATTERNS:
        if pat.search(text):
            return "Blocked: passwords, OTPs, card numbers, and API keys are never stored in memory."
    return None


def resolve_data_dir() -> Path:
    """Use D:\\TaraData on Windows when available; fall back safely otherwise."""
    if os.name == "nt" and Path("D:\\").exists():
        data_dir = PREFERRED_DATA_DIR
    else:
        base = os.environ.get("TARA_DATA_DIR")
        data_dir = Path(base) if base else Path.home() / "TaraData"

    (data_dir / "logs").mkdir(parents=True, exist_ok=True)
    (data_dir / "config").mkdir(parents=True, exist_ok=True)
    (data_dir / "backups").mkdir(parents=True, exist_ok=True)
    (data_dir / "exports").mkdir(parents=True, exist_ok=True)
    return data_dir


class TaraDatabase:
    def __init__(self, db_path: Path | None = None) -> None:
        self.data_dir = resolve_data_dir()
        self.db_path = db_path or (self.data_dir / "tara.db")
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL;")
            self._conn.execute("PRAGMA foreign_keys=ON;")
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS action_logs (
                    id TEXT PRIMARY KEY,
                    timestamp TEXT NOT NULL,
                    action TEXT NOT NULL,
                    category TEXT NOT NULL,
                    tool TEXT NOT NULL,
                    params_json TEXT NOT NULL DEFAULT '{}',
                    outcome TEXT NOT NULL,
                    detail TEXT NOT NULL DEFAULT '',
                    undo_action_json TEXT,
                    undone INTEGER NOT NULL DEFAULT 0
                );
                """
            )
            self._conn.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_action_logs_ts
                ON action_logs (timestamp DESC);
                """
            )
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS memories (
                    id TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    category TEXT NOT NULL DEFAULT 'fact',
                    content TEXT NOT NULL
                );
                """
            )
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS reminders (
                    id TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL,
                    due_at TEXT NOT NULL,
                    title TEXT NOT NULL,
                    kind TEXT NOT NULL DEFAULT 'reminder',
                    status TEXT NOT NULL DEFAULT 'pending'
                );
                """
            )
            self._conn.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_reminders_due
                ON reminders (status, due_at ASC);
                """
            )
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS email_drafts (
                    id TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    recipient TEXT NOT NULL,
                    subject TEXT NOT NULL,
                    body TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'draft'
                );
                """
            )
            self._conn.commit()

    # ---------------- Action Logs ----------------
    def log_action(
        self,
        *,
        action: str,
        category: str,
        tool: str,
        outcome: str,
        detail: str = "",
        params: dict[str, Any] | None = None,
        undo_action: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        entry_id = f"log_{uuid.uuid4().hex[:12]}"
        ts = datetime.now(timezone.utc).isoformat()
        params_json = json.dumps(params or {}, ensure_ascii=False)
        undo_json = json.dumps(undo_action, ensure_ascii=False) if undo_action else None

        with self._lock:
            self._conn.execute(
                """
                INSERT INTO action_logs
                    (id, timestamp, action, category, tool, params_json, outcome, detail, undo_action_json, undone)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0);
                """,
                (entry_id, ts, action, category, tool, params_json, outcome, detail, undo_json),
            )
            self._conn.commit()

        return {
            "id": entry_id,
            "timestamp": ts,
            "action": action,
            "category": category,
            "tool": tool,
            "outcome": outcome,
            "detail": detail,
            "undoable": undo_json is not None,
            "undone": False,
        }

    def get_logs(self, limit: int = 200) -> list[dict[str, Any]]:
        safe_limit = max(1, min(1000, int(limit)))
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT id, timestamp, action, category, tool, outcome, detail, undo_action_json, undone
                FROM action_logs
                ORDER BY timestamp DESC
                LIMIT ?;
                """,
                (safe_limit,),
            ).fetchall()

        return [
            {
                "id": row["id"],
                "timestamp": row["timestamp"],
                "action": row["action"],
                "category": row["category"],
                "tool": row["tool"],
                "outcome": row["outcome"],
                "detail": row["detail"],
                "undoable": row["undo_action_json"] is not None and row["undone"] == 0,
                "undone": bool(row["undone"]),
            }
            for row in rows
        ]

    def get_undo_action(self, log_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT undo_action_json, undone FROM action_logs WHERE id = ?;",
                (log_id,),
            ).fetchone()
        if not row or row["undone"] == 1 or not row["undo_action_json"]:
            return None
        try:
            return json.loads(row["undo_action_json"])
        except json.JSONDecodeError:
            return None

    def mark_undone(self, log_id: str) -> None:
        with self._lock:
            self._conn.execute(
                "UPDATE action_logs SET undone = 1 WHERE id = ?;",
                (log_id,),
            )
            self._conn.commit()

    # ---------------- Memories (Phase 6) ----------------
    def add_memory(self, content: str, category: str = "fact") -> dict[str, Any]:
        cleaned = content.strip()
        if not cleaned:
            return {"ok": False, "error": "Memory text cannot be empty."}
        if len(cleaned) > 1200:
            return {"ok": False, "error": "Memory entry exceeds 1,200 character limit."}
        secret_err = contains_sensitive_secret(cleaned)
        if secret_err:
            return {"ok": False, "error": secret_err}

        safe_cat = category.strip().lower() if category.strip() else "fact"
        if safe_cat not in {"fact", "preference", "project", "person", "note"}:
            safe_cat = "fact"

        mem_id = f"mem_{uuid.uuid4().hex[:12]}"
        ts = datetime.now(timezone.utc).isoformat()
        with self._lock:
            self._conn.execute(
                "INSERT INTO memories (id, created_at, updated_at, category, content) VALUES (?, ?, ?, ?, ?);",
                (mem_id, ts, ts, safe_cat, cleaned),
            )
            self._conn.commit()

        return {
            "ok": True,
            "memory": {
                "id": mem_id,
                "createdAt": ts,
                "updatedAt": ts,
                "category": safe_cat,
                "content": cleaned,
            },
        }

    def list_memories(self, limit: int = 200) -> list[dict[str, Any]]:
        safe_limit = max(1, min(1000, int(limit)))
        with self._lock:
            rows = self._conn.execute(
                "SELECT id, created_at, updated_at, category, content FROM memories ORDER BY updated_at DESC LIMIT ?;",
                (safe_limit,),
            ).fetchall()
        return [
            {
                "id": row["id"],
                "createdAt": row["created_at"],
                "updatedAt": row["updated_at"],
                "category": row["category"],
                "content": row["content"],
            }
            for row in rows
        ]

    def update_memory(self, mem_id: str, content: str, category: str | None = None) -> dict[str, Any]:
        cleaned = content.strip()
        if not cleaned:
            return {"ok": False, "error": "Memory text cannot be empty."}
        if len(cleaned) > 1200:
            return {"ok": False, "error": "Memory entry exceeds 1,200 character limit."}
        secret_err = contains_sensitive_secret(cleaned)
        if secret_err:
            return {"ok": False, "error": secret_err}

        ts = datetime.now(timezone.utc).isoformat()
        with self._lock:
            existing = self._conn.execute(
                "SELECT id, created_at, category FROM memories WHERE id = ?;", (mem_id,)
            ).fetchone()
            if not existing:
                return {"ok": False, "error": f"Memory entry not found: {mem_id}"}
            safe_cat = (
                category.strip().lower()
                if category and category.strip().lower() in {"fact", "preference", "project", "person", "note"}
                else existing["category"]
            )
            self._conn.execute(
                "UPDATE memories SET content = ?, category = ?, updated_at = ? WHERE id = ?;",
                (cleaned, safe_cat, ts, mem_id),
            )
            self._conn.commit()
            return {
                "ok": True,
                "memory": {
                    "id": mem_id,
                    "createdAt": existing["created_at"],
                    "updatedAt": ts,
                    "category": safe_cat,
                    "content": cleaned,
                },
            }

    def delete_memory(self, mem_id: str) -> dict[str, Any]:
        with self._lock:
            cur = self._conn.execute("DELETE FROM memories WHERE id = ?;", (mem_id,))
            self._conn.commit()
        if cur.rowcount == 0:
            return {"ok": False, "error": f"Memory entry not found: {mem_id}"}
        return {"ok": True, "deletedId": mem_id}

    def search_relevant_memories(self, query: str, limit: int = 5) -> list[dict[str, Any]]:
        """Return ONLY facts relevant to the query tokens (never dump the whole DB to Gemini)."""
        raw_tokens = re.findall(r"[a-zA-Z0-9\u0900-\u097F]{2,}", query.lower())
        tokens = [
            tok
            for tok in dict.fromkeys(raw_tokens)
            if tok not in STOPWORDS and (len(tok) >= 3 or any("\u0900" <= ch <= "\u097f" for ch in tok))
        ]
        if not tokens:
            return []

        all_rows = self.list_memories(limit=500)
        scored: list[tuple[int, dict[str, Any]]] = []
        for item in all_rows:
            hay = f"{item['category']} {item['content']}".lower()
            score = 0
            for tok in tokens:
                if any("\u0900" <= ch <= "\u097f" for ch in tok):
                    if tok in hay:
                        score += 1
                elif re.search(rf"\b{re.escape(tok)}\b", hay):
                    score += 1
            if score > 0:
                scored.append((score, item))

        scored.sort(key=lambda pair: (-pair[0], pair[1]["updatedAt"]))
        return [pair[1] for pair in scored[: max(1, min(10, int(limit)))]]

    def export_memories_json(self) -> dict[str, Any]:
        memories = self.list_memories(limit=1000)
        ts_slug = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        export_dir = self.data_dir / "exports"
        export_dir.mkdir(parents=True, exist_ok=True)
        out_path = export_dir / f"tara_memories_{ts_slug}.json"
        payload = {
            "exportedAt": datetime.now(timezone.utc).isoformat(),
            "count": len(memories),
            "memories": memories,
        }
        out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
        return {"ok": True, "path": str(out_path), "count": len(memories), "data": payload}

    def backup_database(self) -> dict[str, Any]:
        ts_slug = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        backup_dir = self.data_dir / "backups"
        backup_dir.mkdir(parents=True, exist_ok=True)
        backup_path = backup_dir / f"tara_backup_{ts_slug}.db"
        with self._lock:
            dest = sqlite3.connect(str(backup_path))
            try:
                self._conn.backup(dest)
            finally:
                dest.close()
        verified = backup_path.exists() and backup_path.stat().st_size > 0
        return {
            "ok": verified,
            "path": str(backup_path),
            "sizeBytes": backup_path.stat().st_size if verified else 0,
            "error": None if verified else "Backup verification failed.",
        }

    # ---------------- Reminders (Phase 6) ----------------
    def add_reminder(self, title: str, due_at_iso: str, kind: str = "reminder") -> dict[str, Any]:
        cleaned = title.strip()
        if not cleaned:
            return {"ok": False, "error": "Reminder title cannot be empty."}
        safe_kind = kind if kind in {"timer", "reminder", "scheduled"} else "reminder"
        rem_id = f"rem_{uuid.uuid4().hex[:10]}"
        ts = datetime.now(timezone.utc).isoformat()
        with self._lock:
            self._conn.execute(
                "INSERT INTO reminders (id, created_at, due_at, title, kind, status) VALUES (?, ?, ?, ?, ?, 'pending');",
                (rem_id, ts, due_at_iso, cleaned, safe_kind),
            )
            self._conn.commit()
        return {
            "ok": True,
            "reminder": {
                "id": rem_id,
                "createdAt": ts,
                "dueAt": due_at_iso,
                "title": cleaned,
                "kind": safe_kind,
                "status": "pending",
            },
        }

    def list_reminders(self, include_done: bool = False) -> list[dict[str, Any]]:
        with self._lock:
            if include_done:
                rows = self._conn.execute(
                    "SELECT id, created_at, due_at, title, kind, status FROM reminders ORDER BY due_at ASC LIMIT 200;"
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT id, created_at, due_at, title, kind, status FROM reminders WHERE status = 'pending' ORDER BY due_at ASC LIMIT 200;"
                ).fetchall()
        return [
            {
                "id": row["id"],
                "createdAt": row["created_at"],
                "dueAt": row["due_at"],
                "title": row["title"],
                "kind": row["kind"],
                "status": row["status"],
            }
            for row in rows
        ]

    def cancel_reminder(self, rem_id: str) -> dict[str, Any]:
        with self._lock:
            cur = self._conn.execute(
                "UPDATE reminders SET status = 'cancelled' WHERE id = ? AND status = 'pending';",
                (rem_id,),
            )
            self._conn.commit()
        if cur.rowcount == 0:
            return {"ok": False, "error": f"Pending reminder not found: {rem_id}"}
        return {"ok": True, "id": rem_id}

    def claim_due_reminders(self, now_iso: str) -> list[dict[str, Any]]:
        due: list[dict[str, Any]] = []
        with self._lock:
            rows = self._conn.execute(
                "SELECT id, title, kind, due_at FROM reminders WHERE status = 'pending' AND due_at <= ? ORDER BY due_at ASC;",
                (now_iso,),
            ).fetchall()
            for row in rows:
                self._conn.execute("UPDATE reminders SET status = 'fired' WHERE id = ?;", (row["id"],))
                due.append(
                    {
                        "id": row["id"],
                        "title": row["title"],
                        "kind": row["kind"],
                        "dueAt": row["due_at"],
                    }
                )
            if rows:
                self._conn.commit()
        return due

    # ---------------- Email Drafts (Phase 6) ----------------
    def save_email_draft(self, recipient: str, subject: str, body: str) -> dict[str, Any]:
        draft_id = f"eml_{uuid.uuid4().hex[:10]}"
        ts = datetime.now(timezone.utc).isoformat()
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO email_drafts (id, created_at, updated_at, recipient, subject, body, status)
                VALUES (?, ?, ?, ?, ?, ?, 'draft');
                """,
                (draft_id, ts, ts, recipient, subject, body),
            )
            self._conn.commit()
        return {
            "id": draft_id,
            "createdAt": ts,
            "updatedAt": ts,
            "recipient": recipient,
            "subject": subject,
            "body": body,
            "status": "draft",
        }

    def get_email_draft(self, draft_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT id, created_at, updated_at, recipient, subject, body, status FROM email_drafts WHERE id = ?;",
                (draft_id,),
            ).fetchone()
        if not row:
            return None
        return {
            "id": row["id"],
            "createdAt": row["created_at"],
            "updatedAt": row["updated_at"],
            "recipient": row["recipient"],
            "subject": row["subject"],
            "body": row["body"],
            "status": row["status"],
        }

    def mark_email_sent(self, draft_id: str) -> None:
        ts = datetime.now(timezone.utc).isoformat()
        with self._lock:
            self._conn.execute(
                "UPDATE email_drafts SET status = 'sent', updated_at = ? WHERE id = ?;",
                (ts, draft_id),
            )
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()
