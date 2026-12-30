"""Phase 4 automated verification tests (cross-platform parts + Windows Recycle Bin check).

Run:
    python helper/test_phase4.py
"""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import files_tools as ft  # noqa: E402
import web_tools as wt  # noqa: E402
import winget_tools as wg  # noqa: E402


def main() -> None:
    # 1. File safety & CRUD (inside temporary workspace on D: or temp dir)
    with tempfile.TemporaryDirectory() as td:
        os.environ["TARA_DATA_DIR"] = td
        # Create
        r_create = ft.create_file("notes/demo.txt", "hello tara phase 4")
        assert r_create["ok"] and r_create["verified"], r_create

        # Overwrite MUST ask first
        r_ow = ft.create_file("notes/demo.txt", "overwrite", confirmed=False)
        assert not r_ow["ok"] and r_ow.get("requiresConfirm") is True, r_ow

        # Read marks untrustedData=True
        r_read = ft.read_file("notes/demo.txt")
        assert r_read["ok"] and r_read.get("untrustedData") is True and "hello tara" in r_read["content"], r_read

        # Search
        r_search = ft.search_files("demo")
        assert r_search["ok"] and len(r_search["results"]) == 1, r_search

        # Copy
        r_copy = ft.copy_file("notes/demo.txt", "notes/demo-copy.txt")
        assert r_copy["ok"] and r_copy["verified"], r_copy

        # Rename
        r_ren = ft.rename_file("notes/demo-copy.txt", "demo-renamed.txt")
        assert r_ren["ok"] and r_ren["verified"], r_ren

        # Move MUST ask first
        r_mv_ask = ft.move_file("notes/demo-renamed.txt", "archive/demo-renamed.txt", confirmed=False)
        assert not r_mv_ask["ok"] and r_mv_ask.get("requiresConfirm") is True, r_mv_ask

        r_mv = ft.move_file("notes/demo-renamed.txt", "archive/demo-renamed.txt", confirmed=True)
        assert r_mv["ok"] and r_mv["verified"], r_mv

        # Delete MUST ask first
        r_del_ask = ft.delete_file_to_bin("archive/demo-renamed.txt", confirmed=False)
        assert not r_del_ask["ok"] and r_del_ask.get("requiresConfirm") is True, r_del_ask

        # Protected system path MUST be blocked
        r_sys = ft.read_file(r"C:\Windows\System32\drivers\etc\hosts" if os.name == "nt" else "/etc/passwd")
        assert not r_sys["ok"] and "Blocked" in r_sys["error"], r_sys

        # Path traversal MUST be blocked on relative paths
        r_trav = ft.read_file("../../etc/passwd")
        assert not r_trav["ok"], r_trav
        print("[FILES] Safety, confirm gates, traversal, and CRUD OK")

    # 2. SSRF protection
    for bad_url in [
        "http://127.0.0.1:3000/api/chat/status",
        "http://localhost:8080",
        "http://169.254.169.254/latest/meta-data/",
        "http://192.168.1.1",
        "http://10.0.0.1",
        "javascript:alert(1)",
        "file:///C:/Windows/win.ini",
    ]:
        ok_url, err = wt.validate_public_url(bad_url)
        assert ok_url is None and err, f"Expected SSRF block for {bad_url}"
    print("[WEB] SSRF & URL scheme checks OK")

    # 3. Winget parser sanity check
    sample = """
Name          Id                 Version  Source
------------------------------------------------
Git           Git.Git            2.47.0   winget
Visual Studio Microsoft.VSCode   1.95.0   winget
"""
    parsed = wg._parse_winget_table(sample)
    assert len(parsed) == 2 and parsed[0]["id"] == "Git.Git" and parsed[0]["source"] == "winget", parsed
    print("[WINGET] Table parser OK")
    print("\nPHASE 4 UNIT CHECKS PASSED.")


if __name__ == "__main__":
    main()
