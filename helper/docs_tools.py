"""Document creation tools for Tara Phase 6 (.txt, .md, .docx, .pdf)."""

from __future__ import annotations

from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

from files_tools import get_workspace_dir, resolve_user_path


def _resolve_doc_path(raw_path: str, ext: str) -> tuple[Path | None, str | None]:
    cleaned = raw_path.strip().strip('"').strip("'")
    if not cleaned:
        return None, "Document filename cannot be empty."
    if not cleaned.lower().endswith(ext):
        cleaned += ext

    p = Path(cleaned)
    if p.is_absolute():
        return resolve_user_path(cleaned)
    docs_root = get_workspace_dir() / "docs"
    docs_root.mkdir(parents=True, exist_ok=True)
    return resolve_user_path(str(docs_root / cleaned))


def create_document(
    raw_path: str,
    title: str,
    content: str,
    doc_format: str = "txt",
    confirmed: bool = False,
) -> dict[str, Any]:
    fmt = doc_format.strip().lower().lstrip(".")
    if fmt not in {"txt", "md", "docx", "pdf"}:
        return {"ok": False, "error": f"Unsupported document format: {fmt}. Use txt, md, docx, or pdf."}

    ext = f".{fmt}"
    path, err = _resolve_doc_path(raw_path, ext)
    if err or not path:
        return {"ok": False, "error": err or "Invalid document path."}

    if path.exists() and not confirmed:
        return {
            "ok": False,
            "requiresConfirm": True,
            "confirmTool": "overwrite_file",
            "target": str(path),
            "source": "Safety policy · Overwrite requires approval",
            "error": f"Document already exists at {path}. Confirm before overwriting.",
        }

    path.parent.mkdir(parents=True, exist_ok=True)
    clean_title = title.strip() or path.stem

    try:
        if fmt in {"txt", "md"}:
            header = f"# {clean_title}\n\n" if fmt == "md" else f"{clean_title}\n{'=' * len(clean_title)}\n\n"
            data = (header + content).encode("utf-8")
            path.write_bytes(data)
        elif fmt == "docx":
            try:
                from docx import Document
            except ImportError as exc:
                return {
                    "ok": False,
                    "error": f"python-docx==1.2.0 is not installed. Run: pip install -r helper\\requirements.txt ({exc})",
                }
            doc = Document()
            doc.add_heading(clean_title, level=1)
            for block in content.split("\n\n"):
                text = block.strip()
                if text:
                    doc.add_paragraph(text)
            doc.save(str(path))
        elif fmt == "pdf":
            try:
                from reportlab.lib.pagesizes import A4
                from reportlab.lib.styles import getSampleStyleSheet
                from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer
            except ImportError as exc:
                return {
                    "ok": False,
                    "error": f"reportlab==5.2.0 is not installed. Run: pip install -r helper\\requirements.txt ({exc})",
                }
            styles = getSampleStyleSheet()
            story = [Paragraph(escape(clean_title), styles["Title"]), Spacer(1, 14)]
            for block in content.split("\n\n"):
                text = block.strip()
                if text:
                    html_block = escape(text).replace("\n", "<br/>")
                    story.append(Paragraph(html_block, styles["BodyText"]))
                    story.append(Spacer(1, 8))
            pdf = SimpleDocTemplate(str(path), pagesize=A4)
            pdf.build(story)

        size = path.stat().st_size if path.exists() else 0
        verified = path.exists() and size > 0
        return {
            "ok": verified,
            "verified": verified,
            "path": str(path),
            "format": fmt,
            "sizeBytes": size,
            "detail": f"Created {fmt.upper()} document at {path} ({size} bytes).",
            "error": None if verified else f"Verification failed for {path}.",
        }
    except Exception as exc:
        return {"ok": False, "error": f"Failed to create {fmt.upper()} document: {exc}"}
