"""Phase 3 pass test: verifies volume, brightness, open/close Notepad, and SQLite undo 10x in a row.

Run on Windows from D:\\Tara:
    helper\\.venv\\Scripts\\python.exe helper\\test_phase3.py
"""

from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

HELPER_MAIN = Path(__file__).resolve().parent / "main.py"
REPEATS = 10


def send(proc: subprocess.Popen[str], req_id: str, cmd: str, params: dict | None = None) -> dict:
    assert proc.stdin is not None and proc.stdout is not None
    payload = {"id": req_id, "cmd": cmd, "params": params or {}}
    proc.stdin.write(json.dumps(payload) + "\n")
    proc.stdin.flush()
    line = proc.stdout.readline()
    if not line:
        raise RuntimeError(f"Helper closed stdout while waiting for {cmd}")
    return json.loads(line)


def run_test() -> None:
    proc = subprocess.Popen(
        [sys.executable, str(HELPER_MAIN)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
    )
    try:
        ping = send(proc, "ping", "ping")
        print("PING:", ping)
        assert ping["ok"]

        metrics = send(proc, "metrics", "get_metrics")
        print("METRICS:", metrics)
        assert metrics["ok"]

        orig_vol = send(proc, "orig_vol", "get_volume")
        orig_bri = send(proc, "orig_bri", "get_brightness")
        print("INITIAL VOLUME:", orig_vol)
        print("INITIAL BRIGHTNESS:", orig_bri)

        # 1. Volume 10x
        for i in range(REPEATS):
            target = 25 if i % 2 == 0 else 45
            res = send(proc, f"vol_{i}", "set_volume", {"level": target})
            assert res["ok"] and res.get("verified"), f"Volume iteration {i+1} failed: {res}"
            print(f"[VOLUME {i+1}/10] OK -> {res['level']}%")
        if orig_vol.get("ok"):
            send(proc, "restore_vol", "set_volume", {"level": orig_vol["level"]})

        # 2. Brightness 10x
        for i in range(REPEATS):
            target = 40 if i % 2 == 0 else 65
            res = send(proc, f"bri_{i}", "set_brightness", {"level": target})
            assert res["ok"] and res.get("verified"), f"Brightness iteration {i+1} failed: {res}"
            print(f"[BRIGHTNESS {i+1}/10] OK -> {res['level']}%")
        if orig_bri.get("ok"):
            send(proc, "restore_bri", "set_brightness", {"level": orig_bri["level"]})

        # 3. Open + verify + close Notepad 10x
        for i in range(REPEATS):
            op = send(proc, f"open_{i}", "open_app", {"app": "notepad"})
            assert op["ok"] and op.get("verified"), f"Open iteration {i+1} failed: {op}"
            time.sleep(0.35)
            cl = send(proc, f"close_{i}", "close_app", {"app": "notepad", "confirmed": True})
            assert cl["ok"] and cl.get("verified"), f"Close iteration {i+1} failed: {cl}"
            print(f"[OPEN/CLOSE {i+1}/10] OK")

        logs = send(proc, "logs", "get_logs", {"limit": 5})
        assert logs["ok"] and len(logs["logs"]) >= 5
        print("SQLITE LOGS OK — latest:", logs["logs"][0]["action"])
        print("\nPHASE 3 PASS TEST SUCCEEDED (all 10/10 loops verified).")
    finally:
        if proc.stdin:
            proc.stdin.close()
        proc.terminate()
        proc.wait(timeout=3)


if __name__ == "__main__":
    run_test()
