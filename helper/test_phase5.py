"""Phase 5 unit checks — wake word prerequisite honesty & helper status."""

from __future__ import annotations

import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from wake_word import WakeWordManager, get_wake_model_path  # noqa: E402


def main() -> None:
    events: list[tuple[float, str]] = []
    logger = logging.getLogger("tara_test_phase5")
    mgr = WakeWordManager(lambda score, name: events.append((score, name)), logger)

    st = mgr.status()
    assert st["ok"] is True, st
    assert "modelPath" in st and st["modelPath"].endswith("hey_tara.onnx"), st
    assert isinstance(st.get("trainingSteps"), list) and len(st["trainingSteps"]) >= 4, st
    assert st["running"] is False

    if not st["available"]:
        start_res = mgr.start()
        assert start_res["ok"] is False, "Must refuse to start without prereqs/model (never fake)"
        assert start_res.get("error"), start_res
        print(f"[WAKE] Honestly reported missing prereqs: {start_res['error']}")
    else:
        print(f"[WAKE] Prerequisites available at {get_wake_model_path()}")

    stop_res = mgr.stop()
    assert stop_res["running"] is False
    print("PHASE 5 UNIT CHECKS PASSED.")


if __name__ == "__main__":
    main()
