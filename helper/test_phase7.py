"""Self-tests for Tara Phase 7: App Packs (Chrome, Explorer, WhatsApp, VS Code, Word, CC40)
and New Skills (AST safety scan, isolated temp-folder test, integrity check, explicit approval, 10x run).

Run:
  python helper/test_phase7.py
"""

from __future__ import annotations

import json
import sys
import tempfile
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import app_packs as ap  # noqa: E402
from skills_manager import SkillsManager, scan_skill_code  # noqa: E402


def main() -> None:
    # 1. App Packs inspection (all 6 packs present, screenshot policy disabled by default, GCC UAC honesty)
    for run in range(10):
        inspected = ap.inspect_all_app_packs()
        assert inspected["ok"] is True
        pack_names = {p["pack"] for p in inspected["packs"]}
        assert pack_names == {"chrome", "explorer", "whatsapp", "vscode", "word", "gcc"}, f"Missing packs: {pack_names}"
        gcc = next(p for p in inspected["packs"] if p["pack"] == "gcc")
        assert gcc["uacBypassAllowed"] is False
        assert "requires boss approval" in inspected["screenshotClickingPolicy"].lower() or "explicit boss approval" in inspected["screenshotClickingPolicy"].lower()

    # WhatsApp send always asks Confirm & validates phone numbers
    bad_wa = ap.dispatch_app_pack("whatsapp", "draft_message", {"phone": "123", "message": "Hi"})
    assert not bad_wa["ok"]
    gate_wa = ap.dispatch_app_pack("whatsapp", "send_message", {"phone": "919876543210", "message": "Hello boss", "confirmed": False})
    assert gate_wa.get("requiresConfirm") is True and gate_wa["confirmTool"] == "whatsapp_send"
    for _ in range(10):
        draft_wa = ap.dispatch_app_pack("whatsapp", "draft_message", {"phone": "+91 98765-43210", "message": "On my way"})
        assert draft_wa["ok"]

    # Chrome SSRF / scheme safety check
    bad_chrome = ap.dispatch_app_pack("chrome", "open_url", {"url": "http://127.0.0.1:8080/admin"})
    assert not bad_chrome["ok"]
    unknown = ap.dispatch_app_pack("nonexistent", "status")
    assert not unknown["ok"]

    print("[APP PACKS] PASS (all 6 packs inspected 10x, WhatsApp confirm gate 10x, SSRF blocked, GCC UAC honest)")

    # 2. New Skills isolated authoring & approval lifecycle
    with tempfile.TemporaryDirectory() as tmp:
        mgr = SkillsManager(Path(tmp))

        # Static AST safety scan rejects dangerous imports & calls
        bad_issues = scan_skill_code("import subprocess\nimport ctypes\neval('1+1')\n")
        assert len(bad_issues) >= 3, f"Expected AST scan failures: {bad_issues}"
        bad_stage = mgr.stage_skill(
            "bad_skill",
            "Unsafe test",
            "import os\nos.system('echo hacked')\n",
            "assert True\n",
        )
        assert not bad_stage["ok"] and bad_stage.get("issues")

        # Failing isolated test blocks approval
        fail_stage = mgr.stage_skill(
            "failing_skill",
            "Fails on purpose",
            "def add(a, b):\n    return a - b\n",
            "import skill\nassert skill.add(2, 3) == 5, 'math broken'\n",
        )
        assert fail_stage["ok"] and fail_stage["skill"]["testPassed"] is False
        blocked_approve = mgr.approve_skill("failing_skill", confirmed=True)
        assert not blocked_approve["ok"]

        # Valid pure-logic skill passes isolated test -> Confirm gate -> tamper check -> approve -> 10x run -> delete
        good_code = (
            "import json, sys\n"
            "def compute(n):\n"
            "    return n * n\n"
            "if __name__ == '__main__':\n"
            "    data = json.loads(sys.stdin.read() or '{}')\n"
            "    n = int(data.get('n', 0))\n"
            "    print(json.dumps({'result': compute(n)}))\n"
        )
        good_test = (
            "import skill\n"
            "assert skill.compute(5) == 25\n"
            "assert skill.compute(0) == 0\n"
            "print('UNIT_TEST_OK')\n"
        )
        staged = mgr.stage_skill("square_calc", "Computes square of an integer", good_code, good_test)
        assert staged["ok"] and staged["skill"]["testPassed"] is True
        assert "UNIT_TEST_OK" in staged["skill"]["testStdout"]

        # Confirm gate before install
        need_confirm = mgr.approve_skill("square_calc", confirmed=False)
        assert need_confirm.get("requiresConfirm") is True and need_confirm["confirmTool"] == "approve_skill"

        # Tamper detection: modifying staged code after test must fail integrity check!
        staged_file = Path(tmp) / "skills_staging" / "square_calc" / "skill.py"
        staged_file.write_text(good_code + "\n# tampered\n", encoding="utf-8")
        tamper_res = mgr.approve_skill("square_calc", confirmed=True)
        assert not tamper_res["ok"] and "Integrity check failed" in tamper_res["error"]

        # Re-stage cleanly and approve
        staged2 = mgr.stage_skill("square_calc", "Computes square of an integer", good_code, good_test)
        assert staged2["ok"] and staged2["skill"]["testPassed"] is True
        approved = mgr.approve_skill("square_calc", confirmed=True)
        assert approved["ok"] and approved["verified"] is True

        # Confirm gate before running installed skill
        cancel_ev = threading.Event()
        run_gate = mgr.run_skill("square_calc", {"n": 7}, False, lambda _p: None, cancel_ev)
        assert run_gate.get("requiresConfirm") is True and run_gate["confirmTool"] == "run_skill"

        # Pass 10 times in a row in isolated subprocesses
        for i in range(1, 11):
            res = mgr.run_skill("square_calc", {"n": i}, True, lambda _p: None, cancel_ev)
            assert res["ok"] and res["exitCode"] == 0, f"Run {i} failed: {res}"
            parsed = json.loads(res["stdout"].strip())
            assert parsed["result"] == i * i, f"Bad result on run {i}: {parsed}"

        # Clean listing & deletion
        listing = mgr.list_skills()
        assert len(listing["installed"]) == 1 and listing["installed"][0]["name"] == "square_calc"
        assert len(listing["staged"]) == 1  # failing_skill still staged
        assert mgr.delete_skill("square_calc")["ok"]
        assert mgr.delete_skill("failing_skill")["ok"]
        assert len(mgr.list_skills()["installed"]) == 0

    print("[SKILLS] PASS (AST scan, failing-test block, SHA-256 tamper block, confirm gates, 10x isolated runs)")
    print("ALL PHASE 7 SELF-TESTS PASSED.")


if __name__ == "__main__":
    main()
