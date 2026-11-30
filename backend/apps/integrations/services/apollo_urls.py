"""Apollo-facing URL helpers."""

from __future__ import annotations

from urllib.parse import urlparse


def normalize_apollo_linkedin_url(url: str) -> str:
    """
    Canonical LinkedIn profile URL for Apollo People Match.

    Strips tracking query params (e.g. miniProfileUrn) and forces
    https://www.linkedin.com/in/{handle}.
    """
    raw = (url or "").strip()
    if not raw:
        return ""
    if "://" not in raw:
        raw = f"https://{raw.lstrip('/')}"
    parsed = urlparse(raw)
    path = (parsed.path or "").strip("/")
    handle = ""
    if path.startswith("in/"):
        handle = path.split("/", 2)[1].split("/")[0]
    if not handle:
        return ""
    handle = handle.split("?")[0].strip()
    if not handle:
        return ""
    return f"https://www.linkedin.com/in/{handle}"
