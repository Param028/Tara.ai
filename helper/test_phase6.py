"""Self-tests for Tara Phase 6: documents, code runner, email, reminders, and SQLite memory.

Run on Windows or Linux:
  python helper/test_phase6.py
"""

from __future__ import annotations

import json
import logging
import os
import sys
import tempfile
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import code_tools as ct  # noqa: E402
from db import TaraDatabase  # noqa: E402
import docs_tools as dt  # noqa: E402
import email_tools as em  # noqa: E402
import reminders_tools as rt  # noqa: E402


def main() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        os.environ["TARA_DATA_DIR"] = tmp
        db_path = Path(tmp) / "tara_test.db"
        db = TaraDatabase(db_path=db_path)

        try:
            # 1. Documents (.txt, .md, overwrite Confirm gate, .docx/.pdf real or honest missing-pkg)
            txt_res = dt.create_document("notes_report", "Weekly Notes", "Line 1\nLine 2", "txt", confirmed=False)
            assert txt_res["ok"] and Path(txt_res["path"]).exists(), f"TXT failed: {txt_res}"
            ow_res = dt.create_document("notes_report", "Weekly Notes", "Overwrite", "txt", confirmed=False)
            assert ow_res.get("requiresConfirm") is True, f"Overwrite gate failed: {ow_res}"
            ow_ok = dt.create_document("notes_report", "Weekly Notes", "Updated body", "txt", confirmed=True)
            assert ow_ok["ok"] and "Updated body" in Path(ow_ok["path"]).read_text(encoding="utf-8")

            md_res = dt.create_document("summary", "Project Summary", "All checks green.", "md", confirmed=False)
            assert md_res["ok"] and Path(md_res["path"]).read_text(encoding="utf-8").startswith("# Project Summary")

            docx_res = dt.create_document("sample_doc", "Tara Doc", "Paragraph one.\n\nParagraph two.", "docx", confirmed=True)
            if docx_res["ok"]:
                assert Path(docx_res["path"]).stat().st_size > 0
                docx_status = "created"
            else:
                assert "python-docx" in str(docx_res.get("error", "")), f"Unexpected DOCX error: {docx_res}"
                docx_status = "honest missing-package error"

            pdf_res = dt.create_document("sample_pdf", "Tara PDF", "Hello <Boss> & team.", "pdf", confirmed=True)
            if pdf_res["ok"]:
                assert Path(pdf_res["path"]).stat().st_size > 0
                pdf_status = "created"
            else:
                assert "reportlab" in str(pdf_res.get("error", "")), f"Unexpected PDF error: {pdf_res}"
                pdf_status = "honest missing-package error"

            print(f"[DOCS] PASS (txt/md/overwrite ok; docx={docx_status}; pdf={pdf_status})")

            # 2. Code runner (traversal block, write, Confirm gate, execute, stdout verified)
            trav = ct.write_project_file("demo_proj", "../../escape.py", "print('bad')", confirmed=True)
            assert not trav["ok"], f"Traversal should fail: {trav}"

            w_res = ct.write_project_file("demo_proj", "hello.py", "print('TARA_CODE_OK', 2 + 2)\n", confirmed=True)
            assert w_res["ok"], f"Code write failed: {w_res}"

            cancel_ev = threading.Event()
            no_confirm = ct.run_project_code("demo_proj", "hello.py", False, lambda _p: None, cancel_ev, timeout_sec=10)
            assert no_confirm.get("requiresConfirm") is True and no_confirm.get("confirmTool") == "run_code"

            run_ok = ct.run_project_code("demo_proj", "hello.py", True, lambda _p: None, cancel_ev, timeout_sec=10)
            assert run_ok["ok"] and run_ok["exitCode"] == 0 and "TARA_CODE_OK 4" in run_ok["stdout"], f"Code run failed: {run_ok}"
            print("[CODE] PASS (traversal blocked, Confirm gate enforced, stdout verified)")

            # 3. Email (invalid address blocked, draft saved, Confirm gate shows recipient/subject/body, honest SMTP check)
            bad_eml = em.draft_email(db, "not-an-email", "Hi", "Body")
            assert not bad_eml["ok"]

            d_res = em.draft_email(db, "boss@example.com", "Status Update", "Phase 6 tests are running.")
            assert d_res["ok"], f"Draft failed: {d_res}"
            draft_id = d_res["draft"]["id"]

            gate = em.send_email_draft(db, draft_id, confirmed=False)
            assert gate.get("requiresConfirm") is True
            assert gate["target"] == "boss@example.com"
            assert "Status Update" in gate["source"]
            assert "Phase 6 tests are running." in gate["error"]

            # Ensure unconfigured SMTP honestly refuses without marking sent
            saved_env = {k: os.environ.pop(k, None) for k in ("TARA_SMTP_HOST", "TARA_SMTP_USER", "TARA_SMTP_PASSWORD", "TARA_SMTP_FROM")}
            try:
                no_smtp = em.send_email_draft(db, draft_id, confirmed=True)
                assert not no_smtp["ok"] and "SMTP is not configured" in str(no_smtp.get("error", ""))
                assert db.get_email_draft(draft_id)["status"] == "draft"
            finally:
                for k, v in saved_env.items():
                    if v is not None:
                        os.environ[k] = v
            print("[EMAIL] PASS (draft saved, Confirm gate exact fields, honest unconfigured SMTP)")

            # 4. Reminders & Scheduler (timer fires + cancel)
            fired: list[dict] = []
            sched = rt.ReminderScheduler(db, on_due=lambda item: fired.append(item), logger=logging.getLogger("tara_test"))
            sched.start()
            try:
                t1 = rt.add_timer_seconds(db, "Check tea", 1, kind="timer")
                t2 = rt.add_timer_seconds(db, "Cancel me", 60, kind="timer")
                assert t1["ok"] and t2["ok"]
                c_res = db.cancel_reminder(t2["reminder"]["id"])
                assert c_res["ok"]

                deadline = time.time() + 4.0
                while time.time() < deadline and not fired:
                    time.sleep(0.2)
                assert any(item["title"] == "Check tea" for item in fired), f"Timer did not fire: {fired}"
                pending = db.list_reminders(include_done=False)
                assert all(r["id"] not in {t1["reminder"]["id"], t2["reminder"]["id"]} for r in pending)
            finally:
                sched.stop()
            print("[REMINDERS] PASS (1s timer fired, status updated, cancel verified)")

            # 5. Memory (CRUD, secret rejection, relevant-only recall, export JSON, SQLite backup)
            sec1 = db.add_memory("My wifi password is supersecret", "note")
            sec2 = db.add_memory("Key AIzaSy1234567890123456789012345678", "note")
            sec3 = db.add_memory("Card 4111 1111 1111 1111", "note")
            assert not sec1["ok"] and not sec2["ok"] and not sec3["ok"]

            m1 = db.add_memory("Boss prefers concise Marathi replies for casual chat.", "preference")
            m2 = db.add_memory("Gigabyte G5 MF laptop has RTX 4050 GPU.", "fact")
            assert m1["ok"] and m2["ok"]

            upd = db.update_memory(m2["memory"]["id"], "Gigabyte G5 MF laptop has i7 12th gen and RTX 4050.", "fact")
            assert upd["ok"] and "i7 12th gen" in upd["memory"]["content"]

            hits = db.search_relevant_memories("Which GPU is in my Gigabyte laptop?", limit=5)
            assert len(hits) == 1 and hits[0]["id"] == m2["memory"]["id"], f"Relevant recall mismatch: {hits}"
            none_hits = db.search_relevant_memories("weather in Tokyo tomorrow", limit=5)
            assert len(none_hits) == 0

            exp = db.export_memories_json()
            assert exp["ok"] and exp["count"] == 2
            exp_data = json.loads(Path(exp["path"]).read_text(encoding="utf-8"))
            assert len(exp_data["memories"]) == 2

            bak = db.backup_database()
            assert bak["ok"] and Path(bak["path"]).stat().st_size > 0

            d_mem = db.delete_memory(m1["memory"]["id"])
            assert d_mem["ok"] and len(db.list_memories()) == 1
            print("[MEMORY] PASS (CRUD, secret block, relevant-only recall, JSON export, SQLite backup)")

            print("ALL PHASE 6 SELF-TESTS PASSED.")
        finally:
            db.close()


if __name__ == "__main__":
    main()
