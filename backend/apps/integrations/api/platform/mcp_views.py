"""MCP Integration status, heartbeat, and token management endpoints."""

from __future__ import annotations

import logging
from datetime import timedelta
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.developers.models import WorkspaceAccessToken
from apps.developers.services.tokens import create_workspace_access_token, lookup_access_token
from apps.integrations.models import Connection, ConnectionStatus, AuthType
from apps.workspaces.models import Workspace, WorkspaceMembership

logger = logging.getLogger(__name__)

# Active threshold: consider connected if activity seen within last 24 hours
ACTIVE_THRESHOLD_HOURS = 24


def _get_workspace_and_check_access(request, workspace_id):
    try:
        ws = Workspace.objects.get(id=workspace_id)
    except Workspace.DoesNotExist:
        return None, Response({"error": "Workspace not found"}, status=status.HTTP_404_NOT_FOUND)

    is_member = WorkspaceMembership.objects.filter(
        workspace=ws,
        user=request.user,
        is_active=True,
    ).exists()

    if not is_member and not request.user.is_superuser:
        return None, Response({"error": "Not authorized for this workspace"}, status=status.HTTP_403_FORBIDDEN)

    return ws, None


@api_view(["GET"])
@permission_classes([permissions.IsAuthenticated])
def mcp_status(request, workspace_id):
    """
    GET /api/v1/{workspace_id}/integrations/mcp/status/
    Returns:
    - Active access token for MCP (or token prefix)
    - Connection status for Claude and ChatGPT
    - Configured server URL
    """
    ws, err_res = _get_workspace_and_check_access(request, workspace_id)
    if err_res:
        return err_res

    # 1. Access Token
    now = timezone.now()
    mcp_shared_conn = Connection.objects.filter(
        workspace=ws,
        provider_key="mcp_shared",
    ).first()

    raw_token = None
    if mcp_shared_conn and isinstance(mcp_shared_conn.credentials, dict):
        raw_token = mcp_shared_conn.credentials.get("raw_token")

    active_pat = None
    if raw_token:
        active_pat = lookup_access_token(raw_token)

    if not active_pat:
        # Provision a fresh token and persist raw_token encrypted in Connection
        # so that the full token is always available for 1-click query parameter URLs
        record, raw_token = create_workspace_access_token(
            workspace=ws,
            created_by=request.user if request.user.is_authenticated else None,
            name="Claude & ChatGPT MCP Integration",
        )
        active_pat = record
        Connection.objects.update_or_create(
            workspace=ws,
            provider_key="mcp_shared",
            external_account_id="",
            defaults={
                "created_by": request.user if request.user.is_authenticated else None,
                "auth_type": AuthType.API_KEY,
                "status": ConnectionStatus.CONNECTED,
                "credentials": {
                    "raw_token": raw_token,
                    "token_prefix": record.token_prefix,
                    "token_id": str(record.id),
                },
            },
        )

    days_left = (active_pat.expires_at - now).days if active_pat.expires_at else 90
    token_data = {
        "id": str(active_pat.id),
        "name": active_pat.name,
        "token_prefix": active_pat.token_prefix,
        "raw_token": raw_token,
        "display_token": raw_token or f"{active_pat.token_prefix}...",
        "expires_at": active_pat.expires_at.isoformat() if active_pat.expires_at else None,
        "days_left": max(days_left, 0),
    }

    # 2. Connection records for Claude and ChatGPT
    claude_conn = Connection.objects.filter(
        workspace=ws,
        provider_key="mcp_claude",
    ).first()

    chatgpt_conn = Connection.objects.filter(
        workspace=ws,
        provider_key="mcp_chatgpt",
    ).first()

    threshold = now - timedelta(hours=ACTIVE_THRESHOLD_HOURS)

    def _format_conn_status(conn, default_name: str, default_transport: str):
        cfg = (conn.config if isinstance(conn.config, dict) else {}) if conn else {}
        is_user_disconnected = cfg.get("disconnected_by_user", False)

        if not conn or conn.status != ConnectionStatus.CONNECTED or is_user_disconnected:
            return {
                "connected": False,
                "status": "disconnected",
                "client_name": default_name,
                "transport": default_transport,
                "last_active": conn.last_sync_at.isoformat() if conn and conn.last_sync_at else None,
                "last_tool": cfg.get("last_tool"),
                "disconnected_at": cfg.get("disconnected_at"),
            }
        
        is_active_recent = conn.last_sync_at and conn.last_sync_at >= threshold
        return {
            "connected": is_active_recent or conn.status == ConnectionStatus.CONNECTED,
            "status": "connected",
            "client_name": cfg.get("client_name", default_name),
            "transport": cfg.get("transport", default_transport),
            "last_active": conn.last_sync_at.isoformat() if conn and conn.last_sync_at else None,
            "last_tool": cfg.get("last_tool"),
        }

    claude_status = _format_conn_status(claude_conn, "Claude", "stdio")
    chatgpt_status = _format_conn_status(chatgpt_conn, "ChatGPT", "streamable-http")

    # Dynamically resolve server URL based on environment:
    # 1. Explicit environment variable (MCP_PUBLIC_SERVER_URL)
    # 2. Production domain (events.pana.space -> https://events.pana.space/mcp)
    # 3. Staging domain (mathiverse.gridapps.in -> https://mathiverse.gridapps.in/mcp)
    # 4. Local development: read active tunnel from mcp-server/tunnel_url.txt or default to localhost:8080
    import os
    from pathlib import Path
    from django.conf import settings

    env_server_url = os.getenv("MCP_PUBLIC_SERVER_URL", "").strip()
    if not env_server_url:
        host = ""
        try:
            host = request.get_host().lower()
        except Exception:
            pass
        origin = str(request.META.get("HTTP_ORIGIN", "")).lower()
        referer = str(request.META.get("HTTP_REFERER", "")).lower()

        # Check for Production environment
        if "events.pana.space" in host or "events.pana.space" in origin or "events.pana.space" in referer or "olai.pana.space" in host:
            env_server_url = "https://mcp-server-production-685a7146.up.railway.app/mcp-yisPJusJV_H0rDzfckYPENSXVRp_LjYh"
        # Check for Staging environment
        elif "gridapps.in" in host or "gridapps.in" in origin or "gridapps.in" in referer or "mathiverse.gridapps.in" in host:
            env_server_url = "https://mcp-server-production-8602.up.railway.app/mcp-yisPJusJV_H0rDzfckYPENSXVRp_LjYh"
        else:
            # Local development: read active tunnel file from project root
            try:
                base_dir = getattr(settings, "BASE_DIR", None)
                if base_dir:
                    tunnel_file = Path(base_dir).parent / "mcp-server" / "tunnel_url.txt"
                    if tunnel_file.exists():
                        content = tunnel_file.read_text(encoding="utf-8").strip()
                        if content:
                            env_server_url = content
            except Exception as e:
                logger.debug("Failed reading tunnel file: %s", e)

    if not env_server_url:
        env_server_url = "http://127.0.0.1:8080/mcp"

    return Response({
        "workspace_id": str(ws.id),
        "workspace_name": ws.name,
        "token": token_data,
        "server_url": env_server_url,
        "local_server_url": "http://127.0.0.1:8080/mcp",
        "connections": {
            "claude": claude_status,
            "chatgpt": chatgpt_status,
        },
        "summary": {
            "total_connected": sum(1 for c in [claude_status, chatgpt_status] if c["connected"]),
            "claude_connected": claude_status["connected"],
            "chatgpt_connected": chatgpt_status["connected"],
        }
    })


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
def mcp_activity(request, workspace_id):
    """
    POST /api/v1/{workspace_id}/integrations/mcp/activity/
    Called when Claude or ChatGPT interacts with the MCP server to record heartbeat.
    """
    try:
        ws = Workspace.objects.get(id=workspace_id)
    except Workspace.DoesNotExist:
        return Response({"error": "Workspace not found"}, status=status.HTTP_404_NOT_FOUND)

    data = request.data or {}
    client = str(data.get("client", "")).strip().lower()  # 'claude' or 'chatgpt'
    if client not in ("claude", "chatgpt"):
        # Infer from client_name
        c_name = str(data.get("client_name", "")).lower()
        if "claude" in c_name:
            client = "claude"
        elif "chatgpt" in c_name:
            client = "chatgpt"
        else:
            client = "claude"  # default

    provider_key = f"mcp_{client}"
    now = timezone.now()

    conn, _ = Connection.objects.get_or_create(
        workspace=ws,
        provider_key=provider_key,
        defaults={
            "auth_type": AuthType.API_KEY,
            "status": ConnectionStatus.CONNECTED,
        }
    )

    cfg = dict(conn.config or {})
    # If explicitly disconnected by user from the UI, do not mark connected
    if cfg.get("disconnected_by_user", False):
        return Response({
            "success": False,
            "provider_key": provider_key,
            "error": f"{client.title()} integration is disconnected by user.",
        }, status=status.HTTP_403_FORBIDDEN)

    if data.get("client_name"):
        cfg["client_name"] = data["client_name"]
    if data.get("transport"):
        cfg["transport"] = data["transport"]
    if data.get("tool"):
        cfg["last_tool"] = data["tool"]
    cfg["last_ip"] = request.META.get("REMOTE_ADDR")

    conn.config = cfg
    conn.status = ConnectionStatus.CONNECTED
    conn.last_sync_at = now
    conn.save(update_fields=["config", "status", "last_sync_at", "updated_at"])

    return Response({
        "success": True,
        "provider_key": provider_key,
        "last_sync_at": now.isoformat(),
    })


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def mcp_toggle_connection(request, workspace_id):
    """
    POST /api/v1/{workspace_id}/integrations/mcp/toggle/
    Allows connecting or disconnecting Claude / ChatGPT directly from the UI.
    Payload: {"client": "claude" | "chatgpt", "action": "connect" | "disconnect"}
    """
    ws, err_res = _get_workspace_and_check_access(request, workspace_id)
    if err_res:
        return err_res

    client = str(request.data.get("client", "")).strip().lower()
    if client not in ("claude", "chatgpt"):
        return Response(
            {"error": "Invalid client specified. Choose 'claude' or 'chatgpt'."},
            status=status.HTTP_400_BAD_REQUEST
        )

    action = str(request.data.get("action", "")).strip().lower()
    provider_key = f"mcp_{client}"
    now = timezone.now()

    conn, _ = Connection.objects.get_or_create(
        workspace=ws,
        provider_key=provider_key,
        defaults={
            "auth_type": AuthType.API_KEY,
            "status": ConnectionStatus.CONNECTED if action == "connect" else ConnectionStatus.DISCONNECTED,
        }
    )

    cfg = dict(conn.config or {})
    if action == "disconnect":
        conn.status = ConnectionStatus.DISCONNECTED
        cfg["disconnected_by_user"] = True
        cfg["disconnected_at"] = now.isoformat()
    else:  # connect or reconnect
        conn.status = ConnectionStatus.CONNECTED
        cfg["disconnected_by_user"] = False
        cfg["connected_at"] = now.isoformat()
        conn.last_sync_at = now

    conn.config = cfg
    conn.save(update_fields=["status", "config", "last_sync_at", "updated_at"])

    return Response({
        "success": True,
        "client": client,
        "action": action,
        "status": conn.status,
        "connected": conn.status == ConnectionStatus.CONNECTED,
    })


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def mcp_generate_token(request, workspace_id):
    """
    POST /api/v1/{workspace_id}/integrations/mcp/generate-token/
    Generates a fresh 90-day personal access token for MCP.
    """
    ws, err_res = _get_workspace_and_check_access(request, workspace_id)
    if err_res:
        return err_res

    name = request.data.get("name", "Claude & ChatGPT MCP Integration")
    record, raw_token = create_workspace_access_token(
        workspace=ws,
        created_by=request.user,
        name=name.strip(),
    )

    Connection.objects.update_or_create(
        workspace=ws,
        provider_key="mcp_shared",
        external_account_id="",
        defaults={
            "created_by": request.user,
            "auth_type": AuthType.API_KEY,
            "status": ConnectionStatus.CONNECTED,
            "credentials": {
                "raw_token": raw_token,
                "token_prefix": record.token_prefix,
                "token_id": str(record.id),
            },
        },
    )

    return Response({
        "success": True,
        "id": str(record.id),
        "name": record.name,
        "raw_token": raw_token,
        "display_token": raw_token,
        "token_prefix": record.token_prefix,
        "expires_at": record.expires_at.isoformat() if record.expires_at else None,
        "days_left": 90,
    }, status=status.HTTP_201_CREATED)
