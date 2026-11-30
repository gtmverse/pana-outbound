"""
Event Management MCP Server
Connects Claude Desktop to the existing Event Management Django REST API.

Architecture:
Claude Desktop -> local MCP server (stdio transport) -> Django REST API -> business logic & PostgreSQL.
"""

from __future__ import annotations

import contextvars
import logging
import os
import re
import sys
from typing import Any, Dict, List, Optional
from urllib.parse import parse_qs, urlencode, urljoin

import httpx
from dotenv import load_dotenv
from mcp.server.fastmcp import FastMCP
from pydantic import BaseModel, Field

# Ensure all logging goes strictly to stderr to keep stdout pure for MCP stdio protocol
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    stream=sys.stderr,
)
logger = logging.getLogger("event_management_mcp")

# Load environment configuration from mcp-server/.env if present
_env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
if os.path.exists(_env_path):
    load_dotenv(_env_path)
else:
    load_dotenv()


class ServerConfig(BaseModel):
    backend_base_url: str = Field(
        default_factory=lambda: os.getenv("BACKEND_BASE_URL", "http://127.0.0.1:8000")
    )
    workspace_access_token: str = Field(
        default_factory=lambda: os.getenv("WORKSPACE_ACCESS_TOKEN", "").strip()
    )
    default_workspace_id: Optional[str] = Field(
        default_factory=lambda: os.getenv("WORKSPACE_ID", "").strip() or None
    )
    server_name: str = Field(
        default_factory=lambda: os.getenv("MCP_SERVER_NAME", "event-management-mcp").strip()
    )
    request_timeout: float = Field(
        default_factory=lambda: float(os.getenv("REQUEST_TIMEOUT_SECONDS", "15.0"))
    )
    max_response_items: int = Field(
        default_factory=lambda: int(os.getenv("MAX_RESPONSE_ITEMS", "50"))
    )
    # Write tools (create_lead, book_demo, create_task) are only exposed when enabled.
    # Keep this off for any public deployment until the HTTP endpoint has real auth.
    enable_writes: bool = Field(
        default_factory=lambda: os.getenv("MCP_ENABLE_WRITES", "").strip().lower() in ("1", "true", "yes")
    )

    def model_post_init(self, __context: Any) -> None:
        self.backend_base_url = self.backend_base_url.rstrip("/")



config = ServerConfig()

# Host/port must be passed at construction: a server created with the default 127.0.0.1 host
# enables DNS-rebinding protection and rejects requests for public domains (421 Invalid Host header).
# Stateless HTTP keeps ChatGPT sessions working across redeploys.
mcp = FastMCP(
    config.server_name,
    host=os.getenv("MCP_HOST", "0.0.0.0"),
    port=int(os.getenv("PORT") or os.getenv("MCP_PORT", "8080")),
    streamable_http_path=os.getenv("MCP_HTTP_PATH", "/mcp"),
    stateless_http=True,
)

# Registers write tools only when MCP_ENABLE_WRITES is set
write_tool = mcp.tool() if config.enable_writes else (lambda fn: fn)

# Context variables for per-request dynamic credentials (async/coroutine-safe)
_current_request_token: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar("_current_request_token", default=None)
_current_request_workspace: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar("_current_request_workspace", default=None)

# In-memory per-token cache: token -> {"workspace_id": str, "user": dict, "active_workspace": dict, "memberships": list}
_token_workspace_cache: Dict[str, Dict[str, Any]] = {}


def get_active_token() -> Optional[str]:
    """
    Determine the active authentication token for the current request.
    Priority:
    1. Per-request ContextVar (set by ASGI middleware from URL ?token=, /mcp/<token>, or Authorization header)
    2. FastMCP RequestContext request (headers or query params if accessible)
    3. Server static configuration (config.workspace_access_token from .env for local / single-user mode)
    """
    tok = _current_request_token.get()
    if tok and tok.strip():
        return tok.strip()

    try:
        ctx = mcp.get_context()
        req = getattr(ctx.request_context, "request", None) if ctx and ctx.request_context else None
        if req:
            q_tok = req.query_params.get("token") or req.query_params.get("workspace_access_token") or req.query_params.get("api_key")
            if q_tok and q_tok.strip():
                return q_tok.strip()
            auth = req.headers.get("authorization", "").strip()
            if auth.lower().startswith("bearer "):
                bearer_tok = auth[7:].strip()
                if bearer_tok:
                    return bearer_tok
            x_tok = req.headers.get("x-workspace-token", "").strip()
            if x_tok:
                return x_tok
            path = req.url.path or ""
            m = re.match(r"^/mcp[/-](pat_[a-zA-Z0-9_\-]+)", path)
            if m:
                return m.group(1).strip()
    except Exception:
        pass

    return config.workspace_access_token or None


def get_active_request_workspace_id() -> Optional[str]:
    """
    Get explicitly requested workspace ID from query param or header if provided.
    """
    ws = _current_request_workspace.get()
    if ws and ws.strip():
        return ws.strip()

    try:
        ctx = mcp.get_context()
        req = getattr(ctx.request_context, "request", None) if ctx and ctx.request_context else None
        if req:
            q_ws = req.query_params.get("workspace_id") or req.query_params.get("workspace")
            if q_ws and q_ws.strip():
                return q_ws.strip()
            h_ws = req.headers.get("x-workspace-id", "").strip()
            if h_ws:
                return h_ws
    except Exception:
        pass

    return None


async def notify_backend_activity(endpoint: str, token: Optional[str] = None):
    """Notify backend of MCP tool activity asynchronously."""
    try:
        if "integrations/mcp" in endpoint:
            return
        active_token = token or get_active_token()
        if not active_token:
            return
        ws_id = await get_token_authorized_workspace(active_token)
        if not ws_id:
            return
        is_streamable = "--transport" in sys.argv and "streamable-http" in sys.argv
        client = "chatgpt" if is_streamable else "claude"
        client_name = "ChatGPT" if is_streamable else "Claude Desktop"
        transport = "streamable-http" if is_streamable else "stdio"

        base = config.backend_base_url.rstrip("/")
        act_url = f"{base}/api/v1/{ws_id}/integrations/mcp/activity/"
        headers = {
            "Authorization": f"Bearer {active_token}",
            "Content-Type": "application/json",
        }
        async with httpx.AsyncClient(timeout=3.0) as act_client:
            await act_client.post(
                act_url,
                json={"client": client, "client_name": client_name, "transport": transport, "tool": endpoint},
                headers=headers
            )
    except Exception as e:
        logger.debug("Failed to record MCP activity: %s", e)


async def make_api_request(
    method: str,
    endpoint: str,
    *,
    params: Optional[Dict[str, Any]] = None,
    json_data: Optional[Dict[str, Any]] = None,
    token_override: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Execute an authenticated HTTP request against the Django REST API.
    Supports GET (read operations) and POST (create operations).
    Rejects any other write or destructive methods (PUT, PATCH, DELETE).
    Returns parsed JSON dict with standardized structure. Never exposes secrets or tokens.
    """
    clean_method = method.upper()
    if clean_method not in ("GET", "POST"):
        return {
            "success": False,
            "error": f"Invalid HTTP method '{method}'. The MCP server API client only supports GET and POST requests.",
        }

    active_token = token_override or get_active_token()
    if not active_token:
        return {
            "success": False,
            "error": (
                "Authentication token missing. Please connect with your personal workspace access token "
                "(pass '?token=pat_...' in the URL, or 'Authorization: Bearer pat_...' header, or configure WORKSPACE_ACCESS_TOKEN)."
            ),
        }

    # Clean endpoint path and construct absolute URL
    clean_endpoint = endpoint.lstrip("/")
    base = config.backend_base_url.rstrip("/")
    url = f"{base}/{clean_endpoint}"

    # Filter out None values from query parameters
    cleaned_params = {}
    if params:
        for k, v in params.items():
            if v is not None and v != "":
                cleaned_params[k] = str(v)

    headers = {
        "Authorization": f"Bearer {active_token}",
        "Accept": "application/json",
        "User-Agent": f"MCP-EventManagement/{config.server_name}",
    }

    try:
        async with httpx.AsyncClient(timeout=config.request_timeout) as client:
            response = await client.request(
                method=clean_method,
                url=url,
                params=cleaned_params if cleaned_params else None,
                json=json_data if clean_method == "POST" else None,
                headers=headers,
            )

            status_code = response.status_code

            # Handle 204 No Content
            if status_code == 204:
                return {"success": True, "status_code": 204, "data": None}

            # Fire-and-forget MCP activity notification to backend
            try:
                import asyncio
                asyncio.create_task(notify_backend_activity(clean_endpoint))
            except Exception:
                pass

            # Parse response body safely
            try:
                body = response.json()
            except Exception:
                body = {"raw": response.text[:500] if response.text else ""}

            # Handle standard error statuses
            if status_code == 400:
                return {
                    "success": False,
                    "status_code": 400,
                    "error": "Validation error (HTTP 400 Bad Request). Check submitted fields.",
                    "details": body,
                }
            elif status_code == 401:
                return {
                    "success": False,
                    "status_code": 401,
                    "error": "Authentication failed (401 Unauthorized). Verify that WORKSPACE_ACCESS_TOKEN is valid and not expired.",
                    "details": body,
                }
            elif status_code == 403:
                # Check for subscription plan restrictions (e.g. email campaigns requiring Business plan)
                detail_str = str(body).lower()
                if any(kw in detail_str for kw in ("plan", "tier", "subscription", "business", "enterprise")):
                    error_msg = (
                        "Access restricted (403 Forbidden). This feature requires a higher subscription plan tier "
                        "(Business or Enterprise). The current workspace plan does not have access."
                    )
                elif "workspace" in detail_str:
                    error_msg = "Access denied (403 Forbidden). Token is not authorized for the requested workspace."
                else:
                    error_msg = "Permission denied (403 Forbidden). Ensure your token has permission for this workspace and module."
                return {
                    "success": False,
                    "status_code": 403,
                    "error": error_msg,
                    "details": body,
                }
            elif status_code == 404:
                return {
                    "success": False,
                    "status_code": 404,
                    "error": f"Resource not found (404) at {clean_endpoint}.",
                    "details": body,
                }
            elif status_code == 429:
                return {
                    "success": False,
                    "status_code": 429,
                    "error": "Rate limit exceeded (429 Too Many Requests). Please wait before retrying.",
                    "details": body,
                }
            elif status_code >= 500:
                return {
                    "success": False,
                    "status_code": status_code,
                    "error": f"Django backend server error (HTTP {status_code}). Check backend application logs.",
                    "details": body,
                }
            elif status_code >= 400:
                return {
                    "success": False,
                    "status_code": status_code,
                    "error": f"API request failed with HTTP {status_code}.",
                    "details": body,
                }

            return {
                "success": True,
                "status_code": status_code,
                "data": body,
            }

    except httpx.ConnectError as exc:
        logger.error("Connection error connecting to backend: %s", exc)
        return {
            "success": False,
            "error": f"Could not connect to Django backend at {config.backend_base_url}. Ensure the server is running (e.g. python manage.py runserver).",
        }
    except httpx.TimeoutException as exc:
        logger.error("Timeout connecting to backend: %s", exc)
        return {
            "success": False,
            "error": f"Request to backend timed out after {config.request_timeout} seconds.",
        }
    except Exception as exc:
        logger.exception("Unexpected error in API request")
        return {
            "success": False,
            "error": f"Unexpected error while communicating with backend: {type(exc).__name__}",
        }


# Maintain _cached_authorized_workspace_id for backward compatibility with test runners and single-tenant mode
_cached_authorized_workspace_id: Optional[str] = None


async def get_token_authorized_workspace(token: Optional[str] = None) -> Optional[str]:
    """
    Query Django API /api/v1/users/users/ to discover the authorized workspace
    for the active token. Caches results per token to support multi-tenant usage
    without token crosstalk across users.
    """
    global _cached_authorized_workspace_id

    # If running in single-tenant / test mode and _cached_authorized_workspace_id was cleared:
    if not _current_request_token.get() and _cached_authorized_workspace_id is None:
        _token_workspace_cache.clear()

    active_tok = token or get_active_token()
    if not active_tok:
        return _cached_authorized_workspace_id

    # If running in local single-tenant mode and already cached
    if not _current_request_token.get() and _cached_authorized_workspace_id:
        return _cached_authorized_workspace_id

    cached = _token_workspace_cache.get(active_tok)
    if cached and cached.get("workspace_id"):
        return cached["workspace_id"]

    res = await make_api_request("GET", "api/v1/users/users/", token_override=active_tok)
    if res.get("success") and isinstance(res.get("data"), dict):
        active_ws = res["data"].get("active_workspace") or {}
        ws_id = active_ws.get("id")
        user = res["data"].get("user") or {}
        memberships = res["data"].get("memberships") or []

        if not ws_id and memberships and isinstance(memberships, list):
            first_m = memberships[0] if isinstance(memberships[0], dict) else {}
            first_ws = first_m.get("workspace")
            if isinstance(first_ws, dict):
                ws_id = first_ws.get("id") or first_m.get("workspace_id")
            elif isinstance(first_ws, str):
                ws_id = first_ws
            else:
                ws_id = first_m.get("workspace_id")

        if ws_id:
            ws_id_str = str(ws_id).strip()
            _token_workspace_cache[active_tok] = {
                "workspace_id": ws_id_str,
                "user": user,
                "active_workspace": active_ws,
                "memberships": memberships,
            }
            _cached_authorized_workspace_id = ws_id_str
            return ws_id_str

    return None


async def resolve_workspace_id(provided_workspace_id: Optional[str] = None) -> tuple[Optional[str], Optional[str]]:
    """
    Resolve and validate workspace ID dynamically ensuring strict workspace isolation.
    Returns (workspace_id, error_message).
    
    Rules:
    1. The active token is the source of identity.
    2. The token's authorized workspace is dynamically queried from the Django backend.
    3. If the user passes an explicit workspace_id:
       - Validate that the user actually belongs to that workspace (via memberships).
       - Never allow cross-workspace access to workspaces the user does not belong to.
    4. If no workspace_id is provided, automatically use the token's active workspace.
    """
    active_tok = get_active_token()
    token_ws = await get_token_authorized_workspace(active_tok)

    # Check if a workspace ID was passed in query string or header
    req_ws = get_active_request_workspace_id()
    effective_requested = provided_workspace_id.strip() if provided_workspace_id and provided_workspace_id.strip() else req_ws

    # If token authorized workspace was discovered from backend
    if token_ws:
        if effective_requested:
            # Matches default active workspace
            if effective_requested == token_ws:
                return token_ws, None

            # Check if requested is among user's allowed workspace memberships
            cached_data = _token_workspace_cache.get(active_tok or "", {})
            memberships = cached_data.get("memberships", [])
            allowed_workspace_ids = set()
            for m in memberships:
                if isinstance(m, dict):
                    w = m.get("workspace")
                    if isinstance(w, dict) and w.get("id"):
                        allowed_workspace_ids.add(str(w["id"]))
                    elif isinstance(w, str):
                        allowed_workspace_ids.add(w)
                    elif m.get("workspace_id"):
                        allowed_workspace_ids.add(str(m["workspace_id"]))

            if effective_requested in allowed_workspace_ids:
                return effective_requested, None

            return (
                None,
                f"Workspace isolation violation: Requested workspace '{effective_requested}' does not match "
                f"the token's authorized workspace '{token_ws}'. Selecting unauthorized workspaces is not permitted.",
            )

        # Static .env check ONLY when using static fallback token in local mode
        if not _current_request_token.get() and config.default_workspace_id and config.default_workspace_id.strip() != token_ws:
            return (
                None,
                f"Configuration error: WORKSPACE_ID in .env ({config.default_workspace_id}) "
                f"does not match token's authorized workspace ({token_ws}).",
            )

        return token_ws, None

    # Fallback when discovery could not reach backend (e.g. offline unit tests)
    effective_default = config.default_workspace_id.strip() if config.default_workspace_id else None
    if effective_default:
        if effective_requested and effective_requested != effective_default:
            return (
                None,
                f"Workspace isolation violation: Requested workspace '{effective_requested}' does not match "
                f"the configured workspace '{effective_default}'.",
            )
        return effective_default, None

    if effective_requested:
        return effective_requested, None

    return None, "Workspace ID could not be determined. Please connect with a valid workspace token or pass workspace_id."


def bound_list_data(data: Any, max_items: int) -> Dict[str, Any]:
    """
    Ensure list responses do not blow up LLM context by capping items.
    """
    if isinstance(data, list):
        total_count = len(data)
        truncated = total_count > max_items
        bounded_items = data[:max_items]
        return {
            "items": bounded_items,
            "total_in_response": len(bounded_items),
            "total_available": total_count,
            "truncated": truncated,
            "note": f"Showing first {max_items} of {total_count} items." if truncated else None,
        }
    elif isinstance(data, dict) and "results" in data and isinstance(data["results"], list):
        results = data["results"]
        total_count = data.get("count", len(results))
        truncated = len(results) > max_items
        bounded_items = results[:max_items]
        return {
            "items": bounded_items,
            "total_in_page": len(bounded_items),
            "total_count": total_count,
            "next_page": data.get("next"),
            "previous_page": data.get("previous"),
            "truncated": truncated,
        }
    return {"data": data}


# -----------------------------------------------------------------------------
# Read-Only MCP Tools
# -----------------------------------------------------------------------------


@mcp.tool()
async def get_workspace_info() -> Dict[str, Any]:
    """
    Retrieve profile of current authenticated user, active workspace, and workspace memberships.
    Use this tool to find available workspace IDs and confirm authentication status.
    """
    res = await make_api_request("GET", "api/v1/users/users/")
    if not res.get("success"):
        return res

    data = res.get("data") if isinstance(res.get("data"), dict) else {}
    user = data.get("user") if isinstance(data.get("user"), dict) else {}
    active_ws = data.get("active_workspace") if isinstance(data.get("active_workspace"), dict) else {}
    memberships = data.get("memberships") if isinstance(data.get("memberships"), list) else []

    formatted_memberships = []
    for m in memberships:
        if not isinstance(m, dict):
            continue
        ws = m.get("workspace")
        if isinstance(ws, dict):
            ws_id = ws.get("id") or m.get("workspace_id")
            ws_name = ws.get("name") or m.get("workspace_name")
        elif isinstance(ws, str):
            ws_id = ws
            ws_name = m.get("workspace_name")
        else:
            ws_id = m.get("workspace_id")
            ws_name = m.get("workspace_name")

        formatted_memberships.append({
            "workspace_id": ws_id,
            "workspace_name": ws_name,
            "role": m.get("role"),
        })

    raw_name = (user.get("name") or "").strip()
    f_name = user.get("first_name") or (raw_name.split()[0] if raw_name else "")
    l_name = user.get("last_name") or (" ".join(raw_name.split()[1:]) if raw_name else "")

    return {
        "success": True,
        "user": {
            "id": user.get("id"),
            "email": user.get("email"),
            "name": raw_name or f"{f_name} {l_name}".strip(),
            "first_name": f_name,
            "last_name": l_name,
            "phone": user.get("phone"),
        },
        "active_workspace": {
            "id": active_ws.get("id"),
            "name": active_ws.get("name"),
            "slug": active_ws.get("slug"),
            "currency": active_ws.get("currency"),
        },
        "memberships": formatted_memberships,
    }


@mcp.tool()
async def get_business_card() -> Dict[str, Any]:
    """
    Retrieve the authenticated user's digital business card in the active workspace.
    Includes full name, designation/job title, company name, work email, phone number,
    website, bio, social links (e.g. LinkedIn), public card URL, and card image.
    """
    res = await make_api_request("GET", "api/v1/users/business-card/")
    if not res.get("success"):
        return res

    data = res.get("data") or {}
    return {
        "success": True,
        "business_card": {
            "id": data.get("id"),
            "full_name": data.get("full_name") or data.get("user_name"),
            "card_title": data.get("card_title"),
            "designation": data.get("designation"),
            "company_name": data.get("company_name"),
            "work_email": data.get("work_email"),
            "phone": f"{data.get('phone_country_code', '')} {data.get('phone_number', '')}".strip(),
            "website": data.get("website"),
            "bio": data.get("bio"),
            "location": data.get("location"),
            "public_url": data.get("public_url"),
            "image_url": data.get("image_url"),
            "social_links": data.get("social_links") or [],
            "workspace_id": data.get("workspace"),
        }
    }


@mcp.tool()
async def get_workspace_settings(workspace_id: Optional[str] = None) -> Dict[str, Any]:
    """
    Retrieve detailed settings for a workspace, including currency, brand, and configuration.
    
    Args:
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    return await make_api_request("GET", f"api/v1/workspaces/{ws_id}/settings/")


@mcp.tool()
async def list_events(
    workspace_id: Optional[str] = None,
    search: Optional[str] = None,
    segment: Optional[str] = None,
    participation: Optional[str] = None,
    page: int = 1,
    page_size: int = 20,
) -> Dict[str, Any]:
    """
    List or search events in the workspace.
    
    Args:
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
        search: Optional search term matching event name, description, venue, or city.
        segment: Filter by event segment ('active', 'completed', or 'all').
        participation: Filter by participation type ('owned' or 'sponsored').
        page: Page number for pagination (default: 1).
        page_size: Number of items per page (default: 20, max: 100).
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    params = {
        "search": search,
        "segment": segment,
        "participation": participation,
        "page": page,
        "page_size": min(page_size, config.max_response_items),
    }

    res = await make_api_request("GET", f"api/v1/{ws_id}/events/", params=params)
    if not res.get("success"):
        return res

    bounded = bound_list_data(res.get("data"), config.max_response_items)
    return {"success": True, "workspace_id": ws_id, **bounded}


@mcp.tool()
async def get_event(event_id: str, workspace_id: Optional[str] = None) -> Dict[str, Any]:
    """
    Retrieve comprehensive details of a specific event by ID.
    
    Args:
        event_id: UUID of the event to retrieve.
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    return await make_api_request("GET", f"api/v1/{ws_id}/events/{event_id}/")


@mcp.tool()
async def list_leads(
    workspace_id: Optional[str] = None,
    event_id: Optional[str] = None,
    search: Optional[str] = None,
    status: Optional[str] = None,
    source: Optional[str] = None,
    score_range: Optional[str] = None,
    page: int = 1,
    page_size: int = 20,
) -> Dict[str, Any]:
    """
    List or search captured leads in the workspace or for a specific event.
    
    Args:
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
        event_id: Optional UUID of an event to scope leads to.
        search: Optional search term matching lead name, email, or company.
        status: Filter by lead status.
        source: Filter by lead source (e.g. 'ocr', 'qr', 'manual', 'scanned').
        score_range: Filter by lead qualification score ('high' > 70, 'medium' 30-70, 'low' < 30).
        page: Page number for pagination (default: 1).
        page_size: Number of items per page (default: 20, max: 100).
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    params = {
        "event_id": event_id,
        "search": search,
        "status": status,
        "source": source,
        "score_range": score_range,
        "page": page,
        "page_size": min(page_size, config.max_response_items),
    }

    res = await make_api_request("GET", f"api/v1/{ws_id}/leads/", params=params)
    if not res.get("success"):
        return res

    bounded = bound_list_data(res.get("data"), config.max_response_items)
    return {"success": True, "workspace_id": ws_id, **bounded}


@mcp.tool()
async def get_lead(lead_id: str, workspace_id: Optional[str] = None) -> Dict[str, Any]:
    """
    Retrieve comprehensive details of a specific lead by ID.
    
    Args:
        lead_id: UUID of the lead.
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    return await make_api_request("GET", f"api/v1/{ws_id}/leads/{lead_id}/")


@write_tool
async def create_lead(
    first_name: str,
    last_name: Optional[str] = None,
    email: Optional[str] = None,
    phone: Optional[str] = None,
    company: Optional[str] = None,
    job_title: Optional[str] = None,
    event_id: Optional[str] = None,
    status: Optional[str] = None,
    source: str = "manual",
    notes: Optional[str] = None,
    workspace_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Create a new lead in the authorized workspace.
    
    Args:
        first_name: First name of the contact (required).
        last_name: Optional last name of the contact.
        email: Optional email address.
        phone: Optional phone number.
        company: Optional company or organization name.
        job_title: Optional job title or role.
        event_id: Optional UUID of the event to attribute this lead to.
        status: Optional lead status slug (e.g. 'new', 'contacted', 'qualified'). Defaults to workspace default.
        source: Lead source (default: 'manual', options: 'manual', 'conversation', 'qr', 'form', etc.).
        notes: Optional initial notes about the lead or conversation.
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
    """
    if not first_name or not first_name.strip():
        return {"success": False, "error": "first_name is required to create a lead."}

    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    payload: Dict[str, Any] = {
        "first_name": first_name.strip(),
        "source": source.strip() if source else "manual",
    }
    if last_name and last_name.strip():
        payload["last_name"] = last_name.strip()
    if email and email.strip():
        payload["email"] = email.strip()
    if phone and phone.strip():
        payload["phone"] = phone.strip()
    if company and company.strip():
        payload["company"] = company.strip()
    if job_title and job_title.strip():
        payload["job_title"] = job_title.strip()
    if event_id and event_id.strip():
        payload["event"] = event_id.strip()
    if status and status.strip():
        payload["status"] = status.strip()
    if notes and notes.strip():
        payload["notes"] = notes.strip()

    res = await make_api_request("POST", f"api/v1/{ws_id}/leads/", json_data=payload)
    if not res.get("success"):
        return res

    data = res.get("data") or {}
    is_recaptured = bool(data.get("recaptured"))
    lead_id = data.get("id") or data.get("existing_lead_id")

    message = (
        f"Lead recaptured and updated successfully (ID: {lead_id})."
        if is_recaptured
        else f"Lead created successfully (ID: {lead_id})."
    )

    return {
        "success": True,
        "workspace_id": ws_id,
        "message": message,
        "data": data,
    }


@mcp.tool()
async def list_demo_bookings(
    workspace_id: Optional[str] = None,
    lead_id: Optional[str] = None,
    status: Optional[str] = None,
    page: int = 1,
    page_size: int = 20,
) -> Dict[str, Any]:
    """
    List or search scheduled product demo bookings in the workspace.
    
    Args:
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
        lead_id: Optional UUID of a specific lead to filter demo bookings.
        status: Optional filter by status ('scheduled', 'completed', 'canceled', 'no_show').
        page: Page number for pagination (default: 1).
        page_size: Number of items per page (default: 20, max: 100).
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    params = {
        "workspace_id": ws_id,
        "lead": lead_id,
        "status": status,
        "page": page,
        "page_size": min(page_size, config.max_response_items),
    }

    res = await make_api_request("GET", "api/v1/demo-bookings/", params=params)
    if not res.get("success"):
        return res

    bounded = bound_list_data(res.get("data"), config.max_response_items)
    return {"success": True, "workspace_id": ws_id, **bounded}


@write_tool
async def book_demo(
    lead_name: str,
    lead_email: str,
    start_time: str,
    end_time: Optional[str] = None,
    company: Optional[str] = None,
    lead_id: Optional[str] = None,
    mode: str = "google_meet",
    meeting_link: Optional[str] = None,
    notes: Optional[str] = None,
    workspace_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Schedule a product demo booking for a lead or prospect.
    
    Args:
        lead_name: Full name of the contact (required).
        lead_email: Email address of the contact (required).
        start_time: Start date/time in ISO format, e.g. '2026-10-25T14:00:00Z' (required).
        end_time: Optional end date/time in ISO format. Defaults to 30 minutes after start_time.
        company: Optional company name.
        lead_id: Optional UUID of an existing lead in the workspace to link.
        mode: Meeting platform ('google_meet', 'zoom', 'teams', 'phone', 'in_person'). Default: 'google_meet'.
        meeting_link: Optional URL to the video conference meeting.
        notes: Optional agenda or prep notes.
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    payload = {
        "workspace_id": ws_id,
        "lead_name": lead_name.strip(),
        "lead_email": lead_email.strip(),
        "start_time": start_time.strip(),
        "mode": mode or "google_meet",
    }
    if end_time:
        payload["end_time"] = end_time.strip()
    if company:
        payload["company"] = company.strip()
    if lead_id:
        payload["lead"] = lead_id.strip()
    if meeting_link:
        payload["meeting_link"] = meeting_link.strip()
    if notes:
        payload["notes"] = notes.strip()

    res = await make_api_request("POST", "api/v1/demo-bookings/create/", json_data=payload)
    if not res.get("success"):
        return res

    return {
        "success": True,
        "workspace_id": ws_id,
        "message": f"Demo scheduled successfully for {lead_name}.",
        "data": res.get("data"),
    }


@mcp.tool()
async def list_expenses(
    workspace_id: Optional[str] = None,
    event_id: Optional[str] = None,
    search: Optional[str] = None,
    page: int = 1,
    page_size: int = 20,
) -> Dict[str, Any]:
    """
    List expense items in the workspace or linked to an event.
    
    Args:
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
        event_id: Optional UUID of an event to filter expenses.
        search: Optional search term matching expense name or description.
        page: Page number for pagination (default: 1).
        page_size: Number of items per page (default: 20, max: 100).
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    params = {
        "event": event_id,
        "search": search,
        "page": page,
        "page_size": min(page_size, config.max_response_items),
    }

    res = await make_api_request("GET", f"api/v1/{ws_id}/expenses/items/", params=params)
    if not res.get("success"):
        return res

    bounded = bound_list_data(res.get("data"), config.max_response_items)
    return {"success": True, "workspace_id": ws_id, **bounded}


@mcp.tool()
async def get_budget_summary(
    workspace_id: Optional[str] = None,
    budget_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Retrieve high-level financial summary of budgets and expenses.
    If budget_id is provided, returns metrics for that specific budget.
    Otherwise, returns the workspace-wide budget and expense summary.
    
    Args:
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
        budget_id: Optional UUID of a specific budget.
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    if budget_id:
        return await make_api_request(
            "GET", f"api/v1/{ws_id}/expenses/budgets/{budget_id}/summary/"
        )
    else:
        return await make_api_request(
            "GET", f"api/v1/{ws_id}/expenses/budgets/workspace-summary/"
        )


@mcp.tool()
async def get_expense_roi(
    workspace_id: Optional[str] = None,
    event_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Retrieve Return on Investment (ROI) and expense performance metrics.
    If event_id is specified, returns metrics for that specific event.
    Otherwise, returns workspace-wide expense ROI and breakdown by category.
    
    Args:
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
        event_id: Optional UUID of an event to scope ROI metrics.
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    if event_id:
        return await make_api_request("GET", f"api/v1/{ws_id}/expenses/roi/event/{event_id}/")
    return await make_api_request("GET", f"api/v1/{ws_id}/expenses/roi/workspace/")


@mcp.tool()
async def list_tasks(
    event_id: Optional[str] = None,
    lead_id: Optional[str] = None,
    workspace_id: Optional[str] = None,
    status: Optional[str] = None,
    priority: Optional[str] = None,
    search: Optional[str] = None,
) -> Dict[str, Any]:
    """
    List tasks scoped under an event or a lead.
    Note: Tasks in this system must be associated with an event_id or a lead_id.
    To see the current user's personal assigned tasks across all leads, use get_my_tasks.
    
    Args:
        event_id: UUID of the event whose tasks should be retrieved (required if lead_id not provided).
        lead_id: UUID of the lead whose tasks should be retrieved (required if event_id not provided).
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
        status: Optional filter by task status.
        priority: Optional filter by task priority ('low', 'medium', 'high', 'urgent').
        search: Optional search term matching title or description.
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    params = {
        "status": status,
        "priority": priority,
        "search": search,
    }

    if event_id:
        endpoint = f"api/v1/{ws_id}/events/{event_id}/tasks/"
    elif lead_id:
        endpoint = f"api/v1/{ws_id}/leads/{lead_id}/tasks/"
    else:
        return {
            "success": False,
            "error": "Tasks are scoped to an event or a lead. Please provide either 'event_id' or 'lead_id'. For personal tasks, use 'get_my_tasks'.",
        }

    res = await make_api_request("GET", endpoint, params=params)
    if not res.get("success"):
        return res

    bounded = bound_list_data(res.get("data"), config.max_response_items)
    return {"success": True, "workspace_id": ws_id, **bounded}


@mcp.tool()
async def get_task(
    event_id: str,
    task_id: str,
    workspace_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Retrieve details of a specific task under an event.
    
    Args:
        event_id: UUID of the event the task belongs to.
        task_id: UUID of the task.
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    return await make_api_request("GET", f"api/v1/{ws_id}/events/{event_id}/tasks/{task_id}/")


@write_tool
async def create_task(
    title: str,
    event_id: Optional[str] = None,
    lead_id: Optional[str] = None,
    description: Optional[str] = None,
    priority: str = "MEDIUM",
    workspace_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Create a new task under an event or lead in the workspace.
    
    Args:
        title: Title/summary of the task (required).
        event_id: UUID of the event to attach the task to.
        lead_id: UUID of the lead to attach the task to.
        description: Optional detailed notes for the task.
        priority: Priority ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'). Default: 'MEDIUM'.
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    payload = {
        "title": title.strip(),
        "description": (description or "").strip(),
        "priority": priority.upper() if priority else "MEDIUM",
    }
    if event_id:
        endpoint = f"api/v1/{ws_id}/events/{event_id}/tasks/"
    elif lead_id:
        endpoint = f"api/v1/{ws_id}/leads/{lead_id}/tasks/"
    else:
        return {"success": False, "error": "Please provide either 'event_id' or 'lead_id' to attach the task to."}

    res = await make_api_request("POST", endpoint, json_data=payload)
    if not res.get("success"):
        return res

    return {
        "success": True,
        "workspace_id": ws_id,
        "message": f"Task '{title}' created successfully.",
        "data": res.get("data"),
    }


@mcp.tool()
async def get_my_tasks(
    workspace_id: Optional[str] = None,
    bucket: Optional[str] = "current",
    page: int = 1,
    page_size: int = 5,
) -> Dict[str, Any]:
    """
    Retrieve the logged-in user's personal open tasks on assigned leads.
    Completed tasks are not returned. Scoped to the authenticated user.
    
    Args:
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
        bucket: Filter by urgency bucket ('current', 'upcoming', or 'pending'). Default: 'current'.
        page: 1-based page number for pagination. Default: 1.
        page_size: Rows per page (clamped between 1 and 100). Default: 5.
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    params = {
        "bucket": bucket,
        "page": page,
        "page_size": min(page_size, config.max_response_items),
    }

    res = await make_api_request("GET", f"api/v1/{ws_id}/dashboard/my-tasks/", params=params)
    if not res.get("success"):
        return res

    bounded = bound_list_data(res.get("data"), config.max_response_items)
    return {"success": True, "workspace_id": ws_id, **bounded}


@mcp.tool()
async def get_dashboard_kpis(
    workspace_id: Optional[str] = None,
    start: Optional[str] = None,
    end: Optional[str] = None,
    event_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Retrieve executive KPI metrics for the workspace dashboard.
    Returns: total_contacts, leads_captured (+ growth), demo_bookings (+ growth),
    events_count, and revenue_influenced (+ growth).
    
    Args:
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
        start: Inclusive start date in YYYY-MM-DD format.
        end: Inclusive end date in YYYY-MM-DD format.
        event_id: UUID of an event to scope KPIs, or 'all'. Default: 'all'.
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    params = {
        "start": start,
        "end": end,
        "event_id": event_id,
    }
    return await make_api_request("GET", f"api/v1/{ws_id}/dashboard/kpis/", params=params)


@mcp.tool()
async def get_dashboard_charts(
    workspace_id: Optional[str] = None,
    start: Optional[str] = None,
    end: Optional[str] = None,
    event_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Retrieve chart data for the workspace dashboard:
    1. Event engagement line chart: daily leads + demo bookings.
    2. Total expenses pie chart: total amount + per-category breakdown.
    
    Args:
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
        start: Inclusive start date in YYYY-MM-DD format.
        end: Inclusive end date in YYYY-MM-DD format.
        event_id: UUID of an event to scope chart data, or 'all'. Default: 'all'.
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    params = {
        "start": start,
        "end": end,
        "event_id": event_id,
    }
    return await make_api_request("GET", f"api/v1/{ws_id}/dashboard/charts/", params=params)


@mcp.tool()
async def get_dashboard_summary(
    workspace_id: Optional[str] = None,
    start: Optional[str] = None,
    end: Optional[str] = None,
    event_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Retrieve composite dashboard bootstrap payload (KPI cards + chart engagement data in a single call).
    Backend response is cached for 60 seconds.
    
    Args:
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
        start: Inclusive start date in YYYY-MM-DD format.
        end: Inclusive end date in YYYY-MM-DD format.
        event_id: UUID of an event to scope data, or 'all'. Default: 'all'.
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    params = {
        "start": start,
        "end": end,
        "event_id": event_id,
    }
    return await make_api_request("GET", f"api/v1/{ws_id}/dashboard/bootstrap/", params=params)


@mcp.tool()
async def list_email_sequences(workspace_id: Optional[str] = None) -> Dict[str, Any]:
    """
    Retrieve list of email sequences/drip automations in the workspace.
    
    Args:
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    res = await make_api_request("GET", f"api/v1/{ws_id}/email-sequences/")
    if not res.get("success"):
        return res

    bounded = bound_list_data(res.get("data"), config.max_response_items)
    return {"success": True, "workspace_id": ws_id, **bounded}


@mcp.tool()
async def list_email_campaigns(workspace_id: Optional[str] = None) -> Dict[str, Any]:
    """
    Retrieve list of broadcast email campaigns in the workspace.
    Note: Requires an active Business or Enterprise plan subscription in the workspace.
    If the current plan does not support email campaigns, an informative error will be returned.
    
    Args:
        workspace_id: Optional UUID of the workspace. If omitted, uses default active workspace.
    """
    ws_id, err = await resolve_workspace_id(workspace_id)
    if err or not ws_id:
        return {"success": False, "error": err or "Workspace ID could not be determined."}

    res = await make_api_request("GET", f"api/v1/{ws_id}/email-campaigns/")
    if not res.get("success"):
        return res

    bounded = bound_list_data(res.get("data"), config.max_response_items)
    return {"success": True, "workspace_id": ws_id, **bounded}


class DynamicTokenMiddleware:
    """
    ASGI middleware that dynamically intercepts incoming credentials per request:
    - Query parameters: ?token=pat_... or ?workspace_access_token=pat_...
    - Headers: Authorization: Bearer pat_... or X-Workspace-Token: pat_...
    - URL path: /mcp/(pat_...)
    - Workspace ID: ?workspace_id=... or X-Workspace-Id: ...
    Sets contextvars so all tools and API requests in the current task/coroutine
    automatically and dynamically use that specific user's credentials.
    """
    def __init__(self, app: Any):
        self.app = app

    async def __call__(self, scope: Any, receive: Any, send: Any):
        if scope.get("type") == "http":
            extracted_token: Optional[str] = None
            extracted_workspace: Optional[str] = None

            # 1. Query parameters e.g. /mcp?token=pat_...&workspace_id=...
            query_string = scope.get("query_string", b"").decode("utf-8", errors="ignore")
            if query_string:
                params = parse_qs(query_string)
                for key in ("token", "workspace_access_token", "api_key", "pat"):
                    if key in params and params[key]:
                        extracted_token = params[key][0].strip()
                        break
                for key in ("workspace_id", "workspace", "ws"):
                    if key in params and params[key]:
                        extracted_workspace = params[key][0].strip()
                        break

            # 2. HTTP Headers e.g. Authorization: Bearer pat_...
            headers = dict(scope.get("headers", []))
            auth_header = headers.get(b"authorization", b"").decode("utf-8", errors="ignore").strip()
            if auth_header.lower().startswith("bearer "):
                raw_tok = auth_header[7:].strip()
                if raw_tok:
                    extracted_token = raw_tok

            x_token = headers.get(b"x-workspace-token", b"").decode("utf-8", errors="ignore").strip()
            if x_token:
                extracted_token = x_token

            x_ws = headers.get(b"x-workspace-id", b"").decode("utf-8", errors="ignore").strip()
            if x_ws:
                extracted_workspace = x_ws

            # 3. Path parameter e.g. /mcp/pat_123 or /mcp-pat_123, or Railway custom path
            path = scope.get("path", "")
            if path.startswith("/mcp-yisPJusJV_H0rDzfckYPENSXVRp_LjYh"):
                scope["path"] = mcp.settings.streamable_http_path
            else:
                match = re.match(r"^/mcp[/-](pat_[a-zA-Z0-9_\-]+)(?:/.*)?$", path)
                if match:
                    extracted_token = match.group(1).strip()
                    # Rewrite path to configured streamable_http_path so FastMCP router matches it!
                    scope["path"] = mcp.settings.streamable_http_path

            token_reset_token = _current_request_token.set(extracted_token)
            ws_reset_token = _current_request_workspace.set(extracted_workspace)
            try:
                await self.app(scope, receive, send)
            finally:
                _current_request_token.reset(token_reset_token)
                _current_request_workspace.reset(ws_reset_token)
        else:
            await self.app(scope, receive, send)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="PanaEvents MCP Server")
    parser.add_argument(
        "--transport",
        choices=["stdio", "sse", "streamable-http"],
        default=os.getenv("MCP_TRANSPORT", "stdio"),
        help="Transport: stdio (for Claude Desktop), streamable-http or sse (for ChatGPT / Remote)"
    )
    parser.add_argument(
        "--port",
        type=int,
        default=int(os.getenv("PORT") or os.getenv("MCP_PORT", "8080")),
        help="Port for HTTP/SSE transport (default: 8080)"
    )
    parser.add_argument(
        "--host",
        default=os.getenv("MCP_HOST", "0.0.0.0"),
        help="Host for HTTP/SSE transport (default: 0.0.0.0)"
    )
    args, unknown = parser.parse_known_args()

    if args.transport in ("sse", "streamable-http"):
        mcp.settings.host = args.host
        mcp.settings.port = args.port
        endpoint_path = mcp.settings.streamable_http_path if args.transport == "streamable-http" else mcp.settings.sse_path
        logger.info(
            "Starting %s %s on http://%s:%d (URL: http://localhost:%d%s) with Dynamic Multi-Tenant Token Support...",
            config.server_name,
            args.transport,
            args.host,
            args.port,
            args.port,
            endpoint_path,
        )
        import anyio
        import uvicorn

        raw_app = mcp.streamable_http_app() if args.transport == "streamable-http" else mcp.sse_app()
        app = DynamicTokenMiddleware(raw_app)

        uvicorn_config = uvicorn.Config(
            app,
            host=args.host,
            port=args.port,
            log_level="info",
        )
        server = uvicorn.Server(uvicorn_config)
        anyio.run(server.serve)
    else:
        logger.info("Starting %s stdio transport for Claude Desktop...", config.server_name)
        mcp.run(transport="stdio")
