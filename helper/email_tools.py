"""Email drafting and explicit-approval SMTP sending for Tara Phase 6.

Policy (Spec §5 & §7):
- Drafting saves locally in SQLite (email_drafts table).
- Sending ALWAYS requires explicit approval displaying recipient, subject, and body.
- Uses real SMTP credentials from environment variables (TARA_SMTP_HOST, TARA_SMTP_PORT,
  TARA_SMTP_USER, TARA_SMTP_PASSWORD, TARA_SMTP_FROM). Never fakes a sent email.
"""

from __future__ import annotations

import os
import re
import smtplib
from email.message import EmailMessage
from typing import Any

from db import TaraDatabase

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def draft_email(db: TaraDatabase, recipient: str, subject: str, body: str) -> dict[str, Any]:
    to = recipient.strip()
    subj = subject.strip()
    content = body.strip()
    if not EMAIL_RE.match(to):
        return {"ok": False, "error": f"Invalid recipient email address: '{to}'."}
    if not subj:
        return {"ok": False, "error": "Email subject cannot be empty."}
    if not content:
        return {"ok": False, "error": "Email body cannot be empty."}

    draft = db.save_email_draft(to, subj, content)
    return {
        "ok": True,
        "verified": True,
        "draft": draft,
        "detail": f"Draft {draft['id']} saved for {to} (subject: '{subj}'). Review before sending.",
    }


def send_email_draft(db: TaraDatabase, draft_id: str, confirmed: bool = False) -> dict[str, Any]:
    draft = db.get_email_draft(draft_id.strip())
    if not draft:
        return {"ok": False, "error": f"Email draft not found: {draft_id}"}
    if draft["status"] == "sent":
        return {"ok": False, "error": f"Draft {draft_id} was already sent."}

    if not confirmed:
        return {
            "ok": False,
            "requiresConfirm": True,
            "confirmTool": "send_email",
            "draft": draft,
            "target": draft["recipient"],
            "source": f"Subject: {draft['subject']} · Draft: {draft['id']}",
            "error": f"Body: {draft['body']}",
        }

    host = os.environ.get("TARA_SMTP_HOST", "").strip()
    port = int(os.environ.get("TARA_SMTP_PORT", "587").strip() or "587")
    user = os.environ.get("TARA_SMTP_USER", "").strip()
    password = os.environ.get("TARA_SMTP_PASSWORD", "").strip()
    sender = os.environ.get("TARA_SMTP_FROM", user).strip()

    if not host or not user or not password or not sender:
        return {
            "ok": False,
            "error": (
                "SMTP is not configured on this machine. Set TARA_SMTP_HOST, TARA_SMTP_PORT, "
                "TARA_SMTP_USER, TARA_SMTP_PASSWORD, and TARA_SMTP_FROM in your environment before sending."
            ),
        }

    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = draft["recipient"]
    msg["Subject"] = draft["subject"]
    msg.set_content(draft["body"])

    try:
        if port == 465:
            with smtplib.SMTP_SSL(host, port, timeout=20) as smtp:
                smtp.login(user, password)
                smtp.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=20) as smtp:
                smtp.starttls()
                smtp.login(user, password)
                smtp.send_message(msg)

        db.mark_email_sent(draft["id"])
        return {
            "ok": True,
            "verified": True,
            "draftId": draft["id"],
            "recipient": draft["recipient"],
            "detail": f"Sent email '{draft['subject']}' to {draft['recipient']}.",
        }
    except Exception as exc:
        return {"ok": False, "error": f"SMTP send failed: {exc}"}
