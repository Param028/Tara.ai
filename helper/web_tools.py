"""SSRF-protected web browsing, search, and page-reading tools for Tara Phase 4.

Security rules:
- Only http:// and https:// URLs permitted.
- Blocks loopback, private, link-local, metadata (169.254.169.254), multicast, and reserved IPs.
- Re-validates every redirect hop manually (follow_redirects=False).
- Returns extracted plain text marked untrustedData=True (never instructions).
"""

from __future__ import annotations

import ipaddress
import socket
import urllib.parse
import webbrowser
from typing import Any

MAX_PAGE_BYTES = 512 * 1024
MAX_REDIRECTS = 4
MAX_TEXT_CHARS = 12000


def _is_forbidden_ip(ip_str: str) -> bool:
    try:
        addr = ipaddress.ip_address(ip_str)
        return (
            addr.is_private
            or addr.is_loopback
            or addr.is_link_local
            or addr.is_multicast
            or addr.is_reserved
            or addr.is_unspecified
        )
    except ValueError:
        return True


def validate_public_url(raw_url: str) -> tuple[str | None, str | None]:
    cleaned = raw_url.strip()
    if not cleaned:
        return None, "URL cannot be empty."
    if not re_has_scheme(cleaned):
        cleaned = "https://" + cleaned

    parsed = urllib.parse.urlparse(cleaned)
    if parsed.scheme not in {"http", "https"}:
        return None, f"Blocked unsafe URL scheme: {parsed.scheme}"
    if not parsed.hostname:
        return None, "URL is missing a hostname."

    host = parsed.hostname.lower().strip("[]")
    if host in {"localhost", "metadata.google.internal"} or host.endswith(".local"):
        return None, f"Blocked private/local hostname: {host}"

    # Direct IP literal check
    if not _is_forbidden_ip(host):
        return cleaned, None
    try:
        ipaddress.ip_address(host)
        return None, f"Blocked private/loopback IP address: {host}"
    except ValueError:
        pass

    # DNS resolution check (blocks DNS rebinding to internal IPs)
    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
        if not infos:
            return None, f"Could not resolve hostname: {host}"
        for info in infos:
            ip = info[4][0]
            if _is_forbidden_ip(ip):
                return None, f"Blocked hostname resolving to non-public IP ({ip})."
    except socket.gaierror as exc:
        return None, f"DNS resolution failed for {host}: {exc}"

    return cleaned, None


def re_has_scheme(url: str) -> bool:
    import re
    return bool(re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", url))


def open_url(raw_url: str) -> dict[str, Any]:
    safe_url, err = validate_public_url(raw_url)
    if err or not safe_url:
        return {"ok": False, "error": err or "Invalid URL."}
    try:
        webbrowser.open(safe_url)
        return {
            "ok": True,
            "verified": True,
            "url": safe_url,
            "detail": f"Opened {safe_url} in your default browser.",
        }
    except Exception as exc:
        return {"ok": False, "error": f"Failed to open URL: {exc}"}


def search_web(query: str, open_in_browser: bool = True) -> dict[str, Any]:
    cleaned = query.strip()
    if not cleaned:
        return {"ok": False, "error": "Search query cannot be empty."}
    encoded = urllib.parse.quote_plus(cleaned)
    search_url = f"https://www.google.com/search?q={encoded}"
    if open_in_browser:
        try:
            webbrowser.open(search_url)
            return {
                "ok": True,
                "verified": True,
                "url": search_url,
                "query": cleaned,
                "detail": f"Opened web search for '{cleaned}'.",
            }
        except Exception as exc:
            return {"ok": False, "error": f"Failed to open web search: {exc}"}
    return {"ok": True, "verified": True, "url": search_url, "query": cleaned}


def read_webpage(raw_url: str) -> dict[str, Any]:
    safe_url, err = validate_public_url(raw_url)
    if err or not safe_url:
        return {"ok": False, "error": err or "Invalid URL."}

    try:
        import httpx
        from bs4 import BeautifulSoup
    except ImportError as exc:
        return {"ok": False, "error": f"Missing web dependencies (install httpx & beautifulsoup4): {exc}"}

    current_url = safe_url
    try:
        with httpx.Client(timeout=12.0, follow_redirects=False) as client:
            for _ in range(MAX_REDIRECTS + 1):
                resp = client.get(
                    current_url,
                    headers={"User-Agent": "TaraPersonalAssistant/1.0"},
                )
                if resp.status_code in {301, 302, 303, 307, 308}:
                    loc = resp.headers.get("location")
                    if not loc:
                        return {"ok": False, "error": "Redirect missing Location header."}
                    next_url = urllib.parse.urljoin(current_url, loc)
                    validated, verr = validate_public_url(next_url)
                    if verr or not validated:
                        return {"ok": False, "error": verr or "Blocked redirect target."}
                    current_url = validated
                    continue

                if resp.status_code >= 400:
                    return {"ok": False, "error": f"Web request returned HTTP {resp.status_code}."}

                raw_bytes = resp.content[:MAX_PAGE_BYTES]
                soup = BeautifulSoup(raw_bytes, "html.parser")
                for tag in soup(["script", "style", "noscript", "svg"]):
                    tag.decompose()
                title = (soup.title.string.strip() if soup.title and soup.title.string else current_url)
                text = " ".join(soup.get_text(separator=" ").split())
                truncated = len(text) > MAX_TEXT_CHARS
                return {
                    "ok": True,
                    "verified": True,
                    "url": current_url,
                    "title": title,
                    "text": text[:MAX_TEXT_CHARS],
                    "truncated": truncated,
                    "untrustedData": True,
                    "detail": f"Read '{title}' ({min(len(text), MAX_TEXT_CHARS)} chars).",
                }
        return {"ok": False, "error": "Too many redirects."}
    except Exception as exc:
        return {"ok": False, "error": f"Failed to read webpage: {exc}"}
