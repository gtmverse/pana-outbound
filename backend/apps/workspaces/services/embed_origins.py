"""Allowed parent origins for iframe-embedded public share pages."""

from __future__ import annotations

from apps.workspaces.models import Workspace


def hostname_to_origins(hostname: str) -> list[str]:
    host = (hostname or "").strip().lower()
    if not host:
        return []

    origins: list[str] = []
    if host.startswith("localhost") or host.startswith("127.0.0.1"):
        origins.append(f"http://{host}")
        origins.append(f"https://{host}")
        return origins

    origins.append(f"https://{host}")
    if not host.startswith("www."):
        origins.append(f"https://www.{host}")
    return origins


def _dedupe_origins(origins: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for origin in origins:
        if origin and origin not in seen:
            seen.add(origin)
            out.append(origin)
    return out


def get_workspace_embed_origins(workspace: Workspace) -> list[str] | None:
    """
    Return explicit https origins allowed to embed this workspace's public pages.

    Hostnames are stored on workspace.metadata.embed_allowed_hostnames (list of strings).

    None means use the permissive platform default (frame-ancestors *).
    """
    metadata = workspace.metadata if isinstance(workspace.metadata, dict) else {}
    configured = metadata.get("embed_allowed_hostnames") or []
    hostnames: list[str] = []
    if isinstance(configured, list):
        hostnames.extend(str(h).strip().lower() for h in configured if str(h).strip())

    if not hostnames:
        return None

    origins: list[str] = []
    for hostname in hostnames:
        origins.extend(hostname_to_origins(hostname))
    return _dedupe_origins(origins)


def build_frame_ancestors_directive(origins: list[str] | None) -> str:
    if not origins:
        return "*"
    return "'self' " + " ".join(origins)
