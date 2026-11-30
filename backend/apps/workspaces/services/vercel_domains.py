"""Optional Vercel Domains API integration for custom share hostnames."""

from __future__ import annotations

import logging
from typing import Any

import requests
from django.conf import settings

logger = logging.getLogger(__name__)


def _vercel_configured() -> bool:
    token = (getattr(settings, "VERCEL_API_TOKEN", None) or "").strip()
    project_id = (getattr(settings, "VERCEL_SHARE_PROJECT_ID", None) or "").strip()
    return bool(token and project_id)


def add_domain_to_vercel(hostname: str) -> dict[str, Any]:
    if not _vercel_configured():
        return {"configured": False, "skipped": True}

    token = settings.VERCEL_API_TOKEN.strip()
    project_id = settings.VERCEL_SHARE_PROJECT_ID.strip()
    url = f"https://api.vercel.com/v10/projects/{project_id}/domains"
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}

    try:
        resp = requests.post(
            url,
            json={"name": hostname},
            headers=headers,
            timeout=20,
        )
        data = resp.json() if resp.content else {}
        if resp.status_code >= 400:
            message = data.get("error", {}).get("message") or resp.text
            return {"configured": True, "ok": False, "error": message, "data": data}
        return {"configured": True, "ok": True, "data": data}
    except requests.RequestException as exc:
        logger.warning("Vercel domain add failed for %s: %s", hostname, exc)
        return {"configured": True, "ok": False, "error": str(exc)}


def get_vercel_domain_status(hostname: str) -> dict[str, Any]:
    if not _vercel_configured():
        return {"configured": False, "skipped": True}

    token = settings.VERCEL_API_TOKEN.strip()
    project_id = settings.VERCEL_SHARE_PROJECT_ID.strip()
    url = f"https://api.vercel.com/v9/projects/{project_id}/domains/{hostname}"
    headers = {"Authorization": f"Bearer {token}"}

    try:
        resp = requests.get(url, headers=headers, timeout=20)
        data = resp.json() if resp.content else {}
        if resp.status_code >= 400:
            message = data.get("error", {}).get("message") or resp.text
            return {"configured": True, "ok": False, "error": message, "data": data}
        verified = bool(data.get("verified"))
        return {"configured": True, "ok": True, "verified": verified, "data": data}
    except requests.RequestException as exc:
        logger.warning("Vercel domain status failed for %s: %s", hostname, exc)
        return {"configured": True, "ok": False, "error": str(exc)}


def sync_vercel_domain(host) -> dict[str, Any]:
    """Register hostname with Vercel and return provider metadata."""
    result = add_domain_to_vercel(host.hostname)
    if not result.get("configured"):
        return result

    if result.get("ok"):
        data = result.get("data") or {}
        host.provider = "vercel"
        host.provider_domain_id = str(data.get("name") or host.hostname)
        host.metadata = {**(host.metadata or {}), "vercel": data}
        host.save(update_fields=["provider", "provider_domain_id", "metadata", "updated_at"])

    status = get_vercel_domain_status(host.hostname)
    if status.get("ok") and status.get("verified"):
        from apps.workspaces.services.public_host import mark_host_active

        mark_host_active(host)
    elif status.get("error"):
        host.last_error = str(status.get("error"))[:2000]
        host.save(update_fields=["last_error", "updated_at"])

    return {**result, "status": status}
