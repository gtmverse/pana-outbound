import logging
import uuid
import requests
import hmac
import hashlib
import json
from urllib.parse import urlencode
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.shortcuts import redirect
from apps.integrations.models import CalendlyEventType, OAuthState
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.leads.models import DemoBooking
from apps.leads.models import Person, Lead
from apps.events.models import Event

logger = logging.getLogger(__name__)


# Calendly OAuth URLs
CALENDLY_AUTH_URL = "https://auth.calendly.com/oauth/authorize"
CALENDLY_TOKEN_URL = "https://auth.calendly.com/oauth/token"
CALENDLY_API_BASE = "https://api.calendly.com"

logger = logging.getLogger(__name__)
_CALENDLY_HTTP_TIMEOUT = 30

CALENDLY_SCHEDULING_API_UNAVAILABLE_CODE = "calendly_scheduling_api_unavailable"
CALENDLY_SLOT_UNAVAILABLE_CODE = "calendly_slot_unavailable"
CALENDLY_SCHEDULING_API_USER_MESSAGE = (
    "Programmatic Calendly booking is only available on paid Calendly plans. "
    "Enter your proposed date and time, paste your Calendly scheduling link, "
    "and share it with the lead. When they book, the demo will sync via Calendly."
)
CALENDLY_SLOT_UNAVAILABLE_USER_MESSAGE = (
    "That time slot is no longer available. Choose another slot."
)


def _extract_calendly_error_message(response):
    """Best-effort message from a Calendly API error response."""
    if response is None:
        return "Unknown Calendly error"
    try:
        body = response.json()
        if isinstance(body, dict):
            # If Calendly returned detailed constraint violations, combine them
            details = body.get("details")
            detail_msgs = []
            if isinstance(details, list):
                for item in details:
                    if isinstance(item, dict):
                        param = item.get("parameter") or item.get("field") or ""
                        msg = item.get("message") or ""
                        if param and msg:
                            detail_msgs.append(f"{param}: {msg}")
                        elif msg:
                            detail_msgs.append(msg)
            if detail_msgs:
                detail_str = "; ".join(detail_msgs)
                base = body.get("message") or body.get("title") or ""
                return f"{base} ({detail_str})" if base else detail_str

            return (
                body.get("message")
                or body.get("title")
                or body.get("detail")
                or body.get("error")
                or str(body)
            )
        return str(body)
    except Exception:
        text = getattr(response, "text", None)
        if text and text.strip():
            return text.strip()
        status_code = getattr(response, "status_code", None)
        reason = getattr(response, "reason", None)
        if status_code:
            return f"HTTP {status_code} {reason or ''}".strip()
        return "Unknown Calendly error"


def _is_scheduling_api_unavailable_message(message, status_code=None):
    """Check if Calendly error indicates programmatic Scheduling API is unavailable."""
    if status_code == 403:
        return True
    if not message:
        return False
    lower = str(message).lower()
    markers = (
        "scheduling api",
        "permission denied",
        "you do not have permission",
        "forbidden",
        "not available on your plan",
        "paid calendly plan",
        "plan doesn't support",
        "plan does not support",
        "unknown calendly error",
        "http 403",
    )
    if "paid" in lower and "scheduling" in lower:
        return True
    return any(marker in lower for marker in markers)


def _is_slot_unavailable_message(message):
    """True when Calendly rejects booking because the slot was taken or unavailable."""
    if not message:
        return False
    lower = str(message).lower()
    markers = (
        "already been scheduled",
        "already scheduled",
        "not available",
        "no longer available",
        "time slot",
        "slot is unavailable",
        "slot unavailable",
        "unavailable for scheduling",
    )
    return any(marker in lower for marker in markers)


def _calendly_api_error_response(error_detail, prefix="Operation failed", status_code=None):
    """Map Calendly errors to structured API responses for the frontend."""
    if status_code == 403 or _is_scheduling_api_unavailable_message(error_detail, status_code):
        return Response(
            {
                "error": CALENDLY_SCHEDULING_API_USER_MESSAGE,
                "code": CALENDLY_SCHEDULING_API_UNAVAILABLE_CODE,
                "calendly_message": error_detail,
            },
            status=status.HTTP_403_FORBIDDEN,
        )
    lower_err = str(error_detail or "").lower()
    if status_code == 401 or "access token is invalid" in lower_err or "unauthenticated" in lower_err or "http 401" in lower_err:
        return Response(
            {
                "error": "Calendly session expired. Please disconnect and reconnect Calendly in Settings.",
                "code": "calendly_auth_failed",
                "calendly_message": error_detail,
            },
            status=status.HTTP_401_UNAUTHORIZED,
        )
    if status_code == 409 or _is_slot_unavailable_message(error_detail):
        return Response(
            {
                "error": CALENDLY_SLOT_UNAVAILABLE_USER_MESSAGE,
                "code": CALENDLY_SLOT_UNAVAILABLE_CODE,
                "calendly_message": error_detail,
            },
            status=status.HTTP_409_CONFLICT,
        )
    if status_code == 400:
        return Response(
            {
                "error": f"{prefix}: {error_detail}",
                "calendly_message": error_detail,
            },
            status=status.HTTP_400_BAD_REQUEST,
        )
    return Response(
        {"error": f"{prefix}: {error_detail}"},
        status=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


def _calendly_webhook_stdout(message: str) -> None:
    """Print webhook diagnostics to stdout in DEBUG only."""
    if settings.DEBUG:
        print(f"[Calendly webhook] {message}", flush=True)


def _deep_collect_utm_tracking(obj, path="", depth=0, max_depth=14, out=None):
    """
    Find every non-empty ``tracking`` dict and top-level ``utm_*`` key groups in a JSON-like tree.
    Calendly sometimes nests tracking under invitee payloads or other objects.
    """
    if out is None:
        out = []
    if depth > max_depth or obj is None:
        return out
    if isinstance(obj, dict):
        t = obj.get("tracking")
        if isinstance(t, dict) and t:
            label = f"{path}.tracking" if path else "tracking"
            out.append((label, dict(t)))
        utm_flat = {k: v for k, v in obj.items() if str(k).startswith("utm_")}
        if utm_flat:
            label = f"{path}.__utm_keys__" if path else "__utm_keys__"
            out.append((label, utm_flat))
        for k, v in obj.items():
            if k == "tracking":
                continue
            child_path = f"{path}.{k}" if path else k
            _deep_collect_utm_tracking(v, child_path, depth + 1, max_depth, out)
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            _deep_collect_utm_tracking(item, f"{path}[{i}]", depth + 1, max_depth, out)
    return out


def _merge_tracking_findings(findings):
    """Single dict for storage (merged utm + tracking blobs)."""
    merged = {}
    for _path, blob in findings:
        if isinstance(blob, dict):
            merged.update(blob)
    return merged or None


def _merge_flat_utm_dicts(*blobs):
    """Merge tracking dicts; later dicts override earlier (webhook last wins over invitee/event)."""
    merged = {}
    for b in blobs:
        if isinstance(b, dict):
            merged.update(b)
    return merged or {}


def _resolve_workspace_event_from_utm_tracking(
    workspace, event_api, invitee_api, webhook_api
):
    """
    Demo QR/scheduling URLs append utm_content=<workspace Event UUID> (Calendly returns
    it on invitee/event payloads). Precedence for overlapping keys: webhook > invitee > event.
    """
    flat = _merge_flat_utm_dicts(
        event_api or {},
        invitee_api or {},
        webhook_api or {},
    )
    raw = flat.get("utm_content")
    if raw is None or raw == "":
        return None
    s = str(raw).strip()
    try:
        eid = uuid.UUID(s)
    except (ValueError, TypeError, AttributeError):
        logger.info("Calendly UTM utm_content is not a valid UUID: %r", raw)
        return None
    ev = Event.objects.filter(id=eid, workspace=workspace).first()
    if not ev:
        logger.warning(
            "Calendly utm_content event %s not found in workspace %s",
            eid,
            workspace.id,
        )
    return ev


def _log_calendly_utm_survey(root: dict, context: str) -> None:
    """
    Log every UTM / tracking blob found anywhere under ``root`` (full webhook body or inner payload).
    See: https://help.calendly.com/hc/en-us/articles/1500005575121
    """
    if not isinstance(root, dict):
        msg = f"UTM survey ({context}): <not a dict>"
        logger.info("Calendly %s", msg)
        _calendly_webhook_stdout(msg)
        return

    findings = _deep_collect_utm_tracking(root)
    if not findings:
        msg = (
            f"UTM/tracking ({context}): <none found> in JSON tree. "
            "Book using a Calendly link that includes UTM/query params. "
            "Note: POST /calendly/sync/ uses the REST API only—if webhooks are not firing, "
            "check tracking on invitee objects below when sync runs, or inspect "
            "`raw_calendly_data.tracking` on DemoBooking."
        )
        logger.info("Calendly %s", msg)
        _calendly_webhook_stdout(msg)
        return

    for path, blob in findings:
        bjson = json.dumps(blob, default=str, indent=2)
        logger.info("Calendly UTM/tracking (%s) at %s:\n%s", context, path, bjson)
        _calendly_webhook_stdout(f"UTM/tracking ({context}) at {path}:\n{bjson}")


def _calendly_sync_stdout(message: str) -> None:
    print(f"[Calendly sync] {message}", flush=True)


def get_user_workspace(user):
    """Get user's primary workspace."""
    # Try to get from workspace membership
    membership = user.memberships.filter(is_active=True).first()
    if membership:
        return membership.workspace
    # Fallback to first created workspace
    return Workspace.objects.filter(owner=user).first()


def resolve_workspace_for_request(request):
    """
    If workspace_id is present (query or JSON body), require membership.
    Otherwise use first active membership workspace.
    Returns (workspace, error_kind) where error_kind is None, 'forbidden', or 'missing'.
    """
    raw = request.query_params.get("workspace_id")
    if raw is None and hasattr(request, "data"):
        raw = request.data.get("workspace_id")
    if raw:
        m = WorkspaceMembership.objects.filter(
            user=request.user, workspace_id=raw, is_active=True
        ).select_related("workspace").first()
        if not m:
            return None, "forbidden"
        return m.workspace, None
    ws = get_user_workspace(request.user)
    if not ws:
        return None, "missing"
    return ws, None


def _get_calendly_integration(workspace, user):
    """Resolve Calendly credentials — Connection row first, legacy table fallback."""
    from apps.integrations.services.credential_resolver import resolve_calendly_integration

    integration = resolve_calendly_integration(workspace.id, user)
    if integration and not getattr(integration, 'is_active', True):
        return None
    return integration


def _refresh_calendly_token_if_needed(integration, *, force: bool = False) -> bool:
    """Refresh access token when near expiry, missing expiry, or force=True."""
    expires_at = integration.expires_at
    if not force:
        if expires_at is None:
            return bool((integration.access_token or "").strip())
        if expires_at >= timezone.now() + timezone.timedelta(minutes=2):
            return True
    rt = integration.refresh_token
    if not rt:
        return False
    from apps.integrations.services.calendly_apps import oauth_credentials

    # Refresh with the same Calendly app that issued the token.
    client_id, client_secret = oauth_credentials(getattr(integration, "oauth_app", ""))
    if not client_id or not client_secret:
        client_id = getattr(settings, "CALENDLY_CLIENT_ID", None)
        client_secret = getattr(settings, "CALENDLY_CLIENT_SECRET", None)
    if not client_id or not client_secret:
        return False
    try:
        r = requests.post(
            CALENDLY_TOKEN_URL,
            data={
                "grant_type": "refresh_token",
                "refresh_token": rt,
                "client_id": client_id,
                "client_secret": client_secret,
            },
            timeout=20,
        )
        r.raise_for_status()
        data = r.json()
        access_token = data.get("access_token")
        if not access_token:
            return False
        integration.access_token_encrypted = access_token
        if data.get("refresh_token"):
            integration.refresh_token_encrypted = data["refresh_token"]
        expires_in = data.get("expires_in", 3600)
        integration.expires_at = timezone.now() + timezone.timedelta(seconds=expires_in)
        integration.raw_response = data
        integration.save(
            update_fields=[
                "access_token_encrypted",
                "refresh_token_encrypted",
                "expires_at",
                "raw_response",
                "updated_at",
            ]
        )
        return True
    except Exception as e:
        logger.warning("Calendly token refresh failed: %s", e)
        return False


def _ensure_calendly_access_token(integration, *, force: bool = False) -> str:
    """Return a valid access token, refreshing when needed."""
    if not _refresh_calendly_token_if_needed(integration, force=force):
        raise ValueError(
            "Calendly session expired. Disconnect and reconnect Calendly in Settings."
        )
    token = (integration.access_token or "").strip()
    if not token:
        raise ValueError("Calendly is not connected.")
    return token


def _calendly_auth_headers(integration, *, force: bool = False) -> dict[str, str]:
    return {"Authorization": f"Bearer {_ensure_calendly_access_token(integration, force=force)}"}


def _calendly_get(integration, url, *, params=None, timeout=_CALENDLY_HTTP_TIMEOUT):
    """GET from Calendly API, refreshing the token and retrying once on 401."""
    response = requests.get(
        url,
        headers=_calendly_auth_headers(integration),
        params=params,
        timeout=timeout,
    )
    if response.status_code == 401:
        response = requests.get(
            url,
            headers=_calendly_auth_headers(integration, force=True),
            params=params,
            timeout=timeout,
        )
    return response


def _calendly_post(integration, url, *, json=None, timeout=_CALENDLY_HTTP_TIMEOUT):
    """POST to Calendly API, refreshing the token and retrying once on 401."""
    headers = {**_calendly_auth_headers(integration), 'Content-Type': 'application/json'}
    response = requests.post(
        url,
        headers=headers,
        json=json,
        timeout=timeout,
    )
    if response.status_code == 401:
        headers = {**_calendly_auth_headers(integration, force=True), 'Content-Type': 'application/json'}
        response = requests.post(
            url,
            headers=headers,
            json=json,
            timeout=timeout,
        )
    return response


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def calendly_connect(request):
    """
    Generate Calendly OAuth URL.
    GET /api/v1/integrations/calendly/connect/
    """
    from apps.integrations.providers.calendly.provider import CalendlyConnector

    workspace = None
    wid = (request.query_params.get('workspace_id') or '').strip()
    if wid:
        m = WorkspaceMembership.objects.filter(
            user=request.user, workspace_id=wid, is_active=True
        ).first()
        if not m:
            return Response(
                {'error': 'Invalid workspace or not a member'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        workspace = m.workspace

    if workspace is not None:
        from apps.billing.entitlements.olai import olai_provider_gate_error

        plan_error = olai_provider_gate_error(workspace, 'calendly')
        if plan_error is not None:
            return Response(plan_error.to_dict(), status=status.HTTP_403_FORBIDDEN)

    try:
        payload = CalendlyConnector().start_connect(
            workspace,
            request.user,
            redirect_uri=request.query_params.get('redirect_uri') or '',
            app_domain=request.query_params.get('app_domain'),
            request=request,
        )
        return Response(payload)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Error in calendly_connect')
        return Response(
            {'error': 'Failed to start Calendly connection'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )


@api_view(['GET'])
@permission_classes([])  # Public endpoint - Calendly redirects here without auth
def calendly_callback(request):
    """
    Handle Calendly OAuth callback.
    GET /api/v1/integrations/calendly/callback/
    """
    from apps.integrations.providers.calendly.provider import CalendlyConnector

    return CalendlyConnector().complete_oauth_redirect(request)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def calendly_status(request):
    """
    Get Calendly integration status.
    GET /api/v1/integrations/calendly/status/?workspace_id=
    """
    workspace, err = resolve_workspace_for_request(request)
    if err == 'forbidden':
        return Response(
            {'error': 'Invalid workspace or not a member'},
            status=status.HTTP_403_FORBIDDEN,
        )
    if not workspace:
        return Response({'connected': False})
    
    integration = _get_calendly_integration(workspace, request.user)
    
    if not integration:
        return Response({'connected': False})
    
    _refresh_calendly_token_if_needed(integration)
    if hasattr(integration, 'refresh_from_db'):
        integration.refresh_from_db()

    if integration.expires_at < timezone.now():
        return Response({
            'connected': False,
            'expired': True
        })
    
    return Response({
        'connected': True,
        'email': integration.calendly_email,
        'name': integration.calendly_name,
        'last_synced_at': integration.last_synced_at,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def calendly_disconnect(request):
    """
    Disconnect Calendly integration.
    POST /api/v1/integrations/calendly/disconnect/  Body: { "workspace_id": "..." }
    """
    from apps.integrations.services import connector_runtime

    workspace, err = resolve_workspace_for_request(request)
    if err == 'forbidden':
        return Response(
            {'error': 'Invalid workspace or not a member'},
            status=status.HTTP_403_FORBIDDEN,
        )
    if not workspace:
        return Response(
            {'error': 'User has no workspace'},
            status=status.HTTP_400_BAD_REQUEST
        )

    if not connector_runtime.disconnect_user('calendly', workspace, request.user):
        return Response(
            {'error': 'Calendly integration not found'},
            status=status.HTTP_404_NOT_FOUND
        )

    return Response({'message': 'Calendly integration disconnected'})


def _event_types_need_resync(integration, workspace) -> bool:
    """True when cache is empty or belongs to a different Calendly user."""
    if not integration or not integration.calendly_user_uri:
        return False
    if not CalendlyEventType.objects.filter(workspace=workspace).exists():
        return True
    config = (integration.connection.config or {}) if integration.connection else {}
    synced_for = config.get('event_types_calendly_user_uri', '')
    return synced_for != integration.calendly_user_uri


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def calendly_event_types(request):
    """
    Get list of Calendly event types from our DB (source of truth for scheduling_url).
    Populated/updated by "Sync Calendly" and refreshed when the connected Calendly
    account changes or the cache is empty.
    GET /api/v1/integrations/calendly/event-types/?workspace_id=
    """
    workspace, err = resolve_workspace_for_request(request)
    if err == 'forbidden':
        return Response(
            {'error': 'Invalid workspace or not a member'},
            status=status.HTTP_403_FORBIDDEN,
        )
    if not workspace:
        return Response(
            {'error': 'User has no workspace'},
            status=status.HTTP_400_BAD_REQUEST
        )

    integration = _get_calendly_integration(workspace, request.user)
    if integration:
        try:
            sync_calendly_event_types(integration, workspace)
        except Exception:
            logger.exception('Calendly event type refresh failed')

    rows = CalendlyEventType.objects.filter(
        workspace=workspace,
        scheduling_url__gt='',
    ).order_by('name')
    event_types = [
        {
            'uri': r.calendly_event_type_uri,
            'name': r.name,
            'slug': r.slug,
            'scheduling_url': r.scheduling_url,
        }
        for r in rows
    ]
    return Response({'event_types': event_types})


def _calendly_availability_window(start_date: str, end_date: str):
    """
    Build Calendly start/end ISO times for a YYYY-MM-DD range.

    Calendly rejects a start_time in the past ("The supplied parameters are
    invalid"), so when the range starts today the start is moved to just after
    now. Returns None for bad dates, (None, None) when the window is fully past.
    """
    from datetime import datetime, timedelta, timezone as dt_timezone

    try:
        start = datetime.strptime(start_date, '%Y-%m-%d').replace(tzinfo=dt_timezone.utc)
        end = datetime.strptime(end_date, '%Y-%m-%d').replace(
            hour=23, minute=59, second=59, tzinfo=dt_timezone.utc
        )
    except ValueError:
        return None

    earliest = (timezone.now() + timedelta(minutes=1)).replace(microsecond=0)
    if start < earliest:
        start = earliest
    if end <= start:
        return None, None

    def fmt(dt):
        return dt.astimezone(dt_timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')

    return fmt(start), fmt(end)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def calendly_available_times(request):
    """
    Proxy Calendly event_type_available_times (max 7-day window).
    GET /api/v1/integrations/calendly/available-times/
      ?workspace_id=&event_type_uri=&start_date=YYYY-MM-DD&end_date=YYYY-MM-DD
    """
    workspace, err = resolve_workspace_for_request(request)
    if err == 'forbidden':
        return Response(
            {'error': 'Invalid workspace or not a member'},
            status=status.HTTP_403_FORBIDDEN,
        )
    if not workspace:
        return Response(
            {'error': 'User has no workspace'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    event_type_uri = request.query_params.get('event_type_uri', '').strip()
    start_date = request.query_params.get('start_date', '').strip()
    end_date = request.query_params.get('end_date', '').strip()
    if not event_type_uri or not start_date or not end_date:
        return Response(
            {'error': 'event_type_uri, start_date, and end_date are required'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    integration = _get_calendly_integration(workspace, request.user)
    if not integration:
        return Response(
            {'error': 'Calendly integration not found'},
            status=status.HTTP_404_NOT_FOUND,
        )

    window = _calendly_availability_window(start_date, end_date)
    if window is None:
        return Response(
            {'error': 'start_date and end_date must be YYYY-MM-DD'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    start_time, end_time = window
    if start_time is None:
        # Whole window is already in the past — nothing bookable.
        return Response({'slots': []})

    params = {
        'event_type': event_type_uri,
        'start_time': start_time,
        'end_time': end_time,
    }

    try:
        response = _calendly_get(
            integration,
            f'{CALENDLY_API_BASE}/event_type_available_times',
            params=params,
            timeout=15,
        )
        response.raise_for_status()
        data = response.json()
        slots = []
        for item in data.get('collection', []):
            if not isinstance(item, dict):
                continue
            obj = item.get('resource') or item
            start_time = obj.get('start_time')
            if not start_time:
                continue
            slot_status = str(obj.get('status') or '').strip().lower()
            if slot_status and slot_status not in ('available', ''):
                continue
            invitees_remaining = obj.get('invitees_remaining')
            if invitees_remaining is not None and invitees_remaining <= 0:
                continue
            slots.append(
                {
                    'start_time': start_time,
                    'status': obj.get('status'),
                    'invitees_remaining': obj.get('invitees_remaining'),
                    'scheduling_url': obj.get('scheduling_url', ''),
                }
            )
        return Response({'slots': slots})
    except requests.RequestException as e:
        status_code = getattr(getattr(e, "response", None), "status_code", None)
        error_detail = str(e)
        if getattr(e, "response", None) is not None:
            error_detail = _extract_calendly_error_message(e.response)
            if status_code in (403, 404) or 'not active' in error_detail.lower():
                return Response(
                    {
                        'error': error_detail,
                        'code': 'calendly_event_type_inactive',
                        'message': (
                            'This Calendly meeting type is inactive or unavailable. '
                            'Activate it in Calendly or run Sync Calendly, then try again.'
                        ),
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
        return _calendly_api_error_response(
            error_detail, prefix="Failed to fetch available times", status_code=status_code
        )


# Calendly location kinds that need no extra value from the booker.
_CALENDLY_CONFERENCE_KINDS = (
    'google_conference',
    'microsoft_teams_conference',
    'zoom_conference',
    'gotomeeting_conference',
    'webex_conference',
)
# Kinds whose value is set on the event type itself (address / link / text).
_CALENDLY_HOST_VALUE_KINDS = ('physical', 'custom', 'inbound_call')


def _pick_calendly_location(locations) -> dict | None:
    """
    Choose a location for POST /invitees from the event type's ``locations``.

    Prefers video conferencing, then host-defined places; skips kinds that need
    invitee input we don't collect (e.g. outbound_call needs the invitee's phone).
    """
    rows = [loc for loc in (locations or []) if isinstance(loc, dict) and loc.get('kind')]
    for loc in rows:
        if loc['kind'] in _CALENDLY_CONFERENCE_KINDS:
            return {'kind': loc['kind']}
    for loc in rows:
        if loc['kind'] in _CALENDLY_HOST_VALUE_KINDS:
            out = {'kind': loc['kind']}
            value = loc.get('location') or loc.get('phone_number')
            if value:
                out['location'] = str(value)
            return out
    for loc in rows:
        if loc['kind'] == 'ask_invitee':
            return {'kind': 'ask_invitee', 'location': 'To be confirmed'}
    return None


def _calendly_invitee_location(integration, event_type_uri: str) -> dict | None:
    """Fetch the event type and pick a bookable location (None if unavailable)."""
    if not str(event_type_uri or '').startswith(CALENDLY_API_BASE):
        return None
    try:
        response = _calendly_get(integration, event_type_uri, timeout=15)
        if response.status_code != 200:
            return None
        resource = (response.json() or {}).get('resource') or {}
        return _pick_calendly_location(resource.get('locations'))
    except Exception:
        logger.warning('Could not load Calendly event type locations', exc_info=True)
        return None


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def calendly_create_meeting(request):
    """
    Create a meeting/booking in Calendly.
    POST /api/v1/integrations/calendly/create-meeting/
    
    Body:
    {
        "workspace_id": "...",
        "event_type_uri": "https://api.calendly.com/event_types/...",
        "invitee_email": "user@example.com",
        "invitee_name": "John Doe",
        "start_time": "2026-01-10T10:00:00Z",
        "timezone": "America/New_York"
    }
    """
    workspace, err = resolve_workspace_for_request(request)
    if err == 'forbidden':
        return Response(
            {'error': 'Invalid workspace or not a member'},
            status=status.HTTP_403_FORBIDDEN,
        )
    if not workspace:
        return Response(
            {'error': 'User has no workspace'},
            status=status.HTTP_400_BAD_REQUEST
        )
    
    integration = _get_calendly_integration(workspace, request.user)
    
    if not integration:
        return Response(
            {'error': 'Calendly integration not found'},
            status=status.HTTP_404_NOT_FOUND
        )
    
    # Validate required fields
    required_fields = ['event_type_uri', 'invitee_email', 'start_time']
    for field in required_fields:
        if field not in request.data:
            return Response(
                {'error': f'Missing required field: {field}'},
                status=status.HTTP_400_BAD_REQUEST
            )

    invitee_payload = {
        'event_type': request.data['event_type_uri'],
        'start_time': request.data['start_time'],
        'invitee': {
            'email': request.data['invitee_email'],
            'name': request.data.get('invitee_name', ''),
        },
    }
    if request.data.get('timezone'):
        invitee_payload['invitee']['timezone'] = request.data['timezone']

    # Calendly's Scheduling API requires a location matching the event type's
    # configured locations ("Specified location kind is not configured...").
    location = _calendly_invitee_location(integration, request.data['event_type_uri'])
    if location:
        invitee_payload['location'] = location

    try:
        response = _calendly_post(
            integration,
            f'{CALENDLY_API_BASE}/invitees',
            json=invitee_payload,
            timeout=15,
        )
        if response.status_code >= 400:
            error_detail = _extract_calendly_error_message(response)
            logger.warning(
                "Calendly POST /invitees failed: status=%s detail=%s",
                response.status_code,
                error_detail,
            )
            return _calendly_api_error_response(
                error_detail,
                prefix="Failed to create meeting",
                status_code=response.status_code,
            )

        invitee_body = response.json()
        resource = invitee_body.get('resource', invitee_body)

        event_uri = resource.get('event', '')
        invitee_uri = resource.get('uri', '')
        meeting_url = resource.get('meeting_url', '') or ''

        if event_uri:
            try:
                event_response = _calendly_get(integration, event_uri, timeout=15)
                if event_response.status_code == 200:
                    event_resource = event_response.json().get('resource', {})
                    loc = event_resource.get('location', {})
                    if not meeting_url:
                        meeting_url = loc.get('join_url', '') or loc.get('location', '')
            except Exception:
                logger.warning('Failed to fetch event location for %s', event_uri, exc_info=True)

        return Response({
            'message': 'Meeting created successfully',
            'event_uri': event_uri,
            'invitee_uri': invitee_uri,
            'meeting_url': meeting_url,
            'booking_url': resource.get('scheduling_url', '') or meeting_url,
        })
    except requests.RequestException as e:
        status_code = getattr(getattr(e, "response", None), "status_code", None)
        error_detail = str(e)
        if getattr(e, "response", None) is not None:
            error_detail = _extract_calendly_error_message(e.response)
        logger.warning(
            "Calendly create meeting request exception: status=%s detail=%s",
            status_code,
            error_detail,
        )
        return _calendly_api_error_response(
            error_detail, prefix="Failed to create meeting", status_code=status_code
        )
    except Exception as e:
        logger.error("Unexpected error in calendly_create_meeting: %s", e, exc_info=True)
        return Response(
            {'error': f'Failed to create meeting: {str(e)}'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )


def sync_calendly_event_types(integration, workspace):
    """
    Fetch active event types from Calendly API and UPSERT into CalendlyEventType.
    Removes stale rows from prior accounts or deleted Calendly event types.
    Only this (and thus "Sync Calendly") updates scheduling_url; between syncs
    the same event type yields the same QR.
    """
    calendly_user_uri = (integration.calendly_user_uri or '').strip()
    if not calendly_user_uri:
        logger.warning('Calendly event type sync skipped: missing calendly_user_uri')
        return 0

    params = {'user': calendly_user_uri, 'count': 100, 'active': 'true'}
    response = _calendly_get(
        integration,
        f'{CALENDLY_API_BASE}/event_types',
        params=params,
    )
    response.raise_for_status()
    data = response.json()
    seen_uris: list[str] = []
    for item in data.get('collection', []):
        if not isinstance(item, dict):
            continue
        obj = item.get('resource') or item
        if obj.get('active') is False:
            continue
        uri = obj.get('uri') or item.get('uri', '')
        if not uri:
            continue
        name = obj.get('name', '')
        slug = obj.get('slug', '')
        scheduling_url = obj.get('scheduling_url', '')
        if not scheduling_url and uri.startswith('http'):
            try:
                et_resp = _calendly_get(integration, uri)
                if et_resp.status_code == 200:
                    et_data = et_resp.json()
                    r = et_data.get('resource', et_data)
                    name = r.get('name', name)
                    slug = r.get('slug', slug)
                    scheduling_url = r.get('scheduling_url', scheduling_url)
                    if r.get('active') is False:
                        continue
            except Exception:
                pass
        scheduling_url = (scheduling_url or '').strip()
        if not scheduling_url:
            continue
        CalendlyEventType.objects.update_or_create(
            workspace=workspace,
            calendly_event_type_uri=uri,
            defaults={'name': name, 'slug': slug, 'scheduling_url': scheduling_url or ''},
        )
        seen_uris.append(uri)

    stale = CalendlyEventType.objects.filter(workspace=workspace)
    if seen_uris:
        stale.exclude(calendly_event_type_uri__in=seen_uris).delete()
    else:
        stale.delete()

    connection = getattr(integration, 'connection', None)
    if connection is not None:
        config = dict(connection.config or {})
        config['event_types_calendly_user_uri'] = calendly_user_uri
        connection.config = config
        connection.updated_at = timezone.now()
        connection.save(update_fields=['config', 'updated_at'])

    return len(seen_uris)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def calendly_sync(request):
    """
    Manually sync bookings and event types from Calendly.
    Event types are UPSERTed into CalendlyEventType; scheduling_url there
    is the source of truth for QR. Only this sync updates it.
    POST /api/v1/integrations/calendly/sync/  Body: { "workspace_id": "..." }
    """
    workspace, err = resolve_workspace_for_request(request)
    if err == 'forbidden':
        return Response(
            {'error': 'Invalid workspace or not a member'},
            status=status.HTTP_403_FORBIDDEN,
        )
    if not workspace:
        return Response(
            {'error': 'User has no workspace'},
            status=status.HTTP_400_BAD_REQUEST
        )
    
    integration = _get_calendly_integration(workspace, request.user)
    
    if not integration:
        return Response(
            {'error': 'Calendly is not connected. Connect Calendly in Settings to sync.'},
            status=status.HTTP_400_BAD_REQUEST
        )
    
    try:
        sync_count = sync_calendly_bookings(integration, workspace)
        event_type_count = sync_calendly_event_types(integration, workspace)
        integration.last_synced_at = timezone.now()
        integration.save()
        
        return Response({
            'message': f'Synced {sync_count} bookings and {event_type_count} event types from Calendly',
            'count': sync_count,
            'event_type_count': event_type_count,
        })
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception("Calendly sync failed")
        return Response(
            {'error': 'Sync failed'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )


@api_view(['POST'])
@permission_classes([])  # Public endpoint for webhooks
def calendly_webhook(request):
    """
    Handle Calendly webhook events.
    POST /api/v1/integrations/calendly/webhook/
    """
    from apps.integrations.services import connector_runtime

    response = connector_runtime.handle_webhook_via_connector('calendly', request, workspace_id=None)
    if response is not None:
        return response
    return Response({'error': 'Calendly webhook handler not available'}, status=status.HTTP_501_NOT_IMPLEMENTED)


def register_webhook(integration, request):
    """Register webhook with Calendly."""
    webhook_url = f"{request.build_absolute_uri('/').rstrip('/')}/api/v1/integrations/calendly/webhook/"
    webhook_signing_key = getattr(settings, 'CALENDLY_WEBHOOK_SIGNING_KEY', '')
    
    headers = _calendly_auth_headers(integration)
    webhook_data = {
        'url': webhook_url,
        'events': ['invitee.created', 'invitee.canceled', 'invitee.updated'],
        'organization': integration.calendly_organization_uri,
        'scope': 'organization',
    }
    
    try:
        response = requests.post(
            f'{CALENDLY_API_BASE}/webhook_subscriptions',
            headers=headers,
            json=webhook_data,
            timeout=_CALENDLY_HTTP_TIMEOUT,
        )
        response.raise_for_status()
        webhook_response = response.json()
        
        webhook_resource = webhook_response.get('resource', {})
        integration.webhook_id = webhook_resource.get('uri', '')
        integration.save(update_fields=['webhook_id', 'updated_at'])
    except requests.RequestException as e:
        print(f"Failed to register webhook: {str(e)}")
        raise


def delete_webhook(integration):
    """Delete webhook from Calendly."""
    if not integration.webhook_id:
        return
    
    try:
        requests.delete(
            integration.webhook_id,
            headers=_calendly_auth_headers(integration),
            timeout=_CALENDLY_HTTP_TIMEOUT,
        )
    except requests.RequestException as e:
        print(f"Failed to delete webhook: {str(e)}")


def sync_calendly_bookings(integration, workspace):
    """Sync bookings from Calendly API."""
    count = 0
    
    # Get scheduled events - use user URI and include date range for better results
    from datetime import datetime, timedelta
    now = datetime.utcnow()
    # Get events from past 30 days to future 90 days
    min_start_time = (now - timedelta(days=30)).isoformat() + 'Z'
    max_start_time = (now + timedelta(days=90)).isoformat() + 'Z'
    
    params = {
        'user': integration.calendly_user_uri,
        'count': 100,
        'min_start_time': min_start_time,
        'max_start_time': max_start_time,
    }
    
    try:
        response = _calendly_get(
            integration,
            f'{CALENDLY_API_BASE}/scheduled_events',
            params=params,
        )
        response.raise_for_status()
        events_data = response.json()
        
        events = events_data.get('collection', [])
        print(f"Found {len(events)} scheduled events from Calendly")
        
        # Log pagination info if available
        if 'pagination' in events_data:
            print(f"Pagination: {events_data['pagination']}")
        
        for event_item in events:
            # Calendly API returns: { "uri": "...", "resource": {...} }
            event_uri = event_item.get('uri', '')
            event_resource = event_item.get('resource', {})
            
            if not event_uri:
                print(f"Skipping event - no URI found: {event_item}")
                continue
            
            # Get invitees for each event (Calendly: use /scheduled_events/{uuid}/invitees;
            # /event_invitees returns 404 for many orgs/API versions.)
            try:
                invitees = []
                
                # Fetch full event details first
                print(f"Fetching full event details for {event_uri}")
                event_details_response = _calendly_get(integration, event_uri)
                full_event_data = event_item  # Default to original event_item
                if event_details_response.status_code == 200:
                    event_details = event_details_response.json()
                    full_event_data = event_details
                    event_resource = event_details.get('resource', {})
                    print(f"Event resource keys: {list(event_resource.keys())}")
                    print(f"Event name: {event_resource.get('name', 'N/A')}")
                    print(f"Event start_time: {event_resource.get('start_time', 'N/A')}")
                    
                    if 'invitees' in event_resource:
                        embedded_invitees = event_resource.get('invitees', [])
                        print(f"Found {len(embedded_invitees)} invitees embedded in event")
                        if embedded_invitees:
                            invitees = embedded_invitees if isinstance(embedded_invitees, list) else [embedded_invitees]
                
                if len(invitees) == 0:
                    event_uuid = event_uri.rstrip('/').split('/')[-1]
                    invitees_response = _calendly_get(
                        integration,
                        f'{CALENDLY_API_BASE}/scheduled_events/{event_uuid}/invitees',
                        params={'count': 100},
                    )
                    if invitees_response.status_code == 200:
                        invitees_data = invitees_response.json()
                        invitees = invitees_data.get('collection', [])
                        print(
                            f"scheduled_events/{event_uuid}/invitees: {len(invitees)} invitee(s)"
                        )
                    else:
                        print(
                            f"scheduled_events/{event_uuid}/invitees failed "
                            f"{invitees_response.status_code}: "
                            f"{invitees_response.text[:500]}"
                        )
                
                # Fallback: event_guests URIs on the event resource
                if len(invitees) == 0 and event_resource:
                    event_guests = event_resource.get('event_guests', [])
                    print(f"Event guests: {len(event_guests)}")
                    if event_guests:
                        for guest in event_guests:
                            if isinstance(guest, dict):
                                guest_uri = guest.get('uri', '')
                                if guest_uri and guest_uri.startswith('http'):
                                    try:
                                        guest_response = _calendly_get(integration, guest_uri)
                                        if guest_response.status_code == 200:
                                            guest_data = guest_response.json()
                                            invitees.append(guest_data)
                                    except Exception as e:
                                        print(f"Error fetching guest {guest_uri}: {str(e)}")
                                else:
                                    invitees.append(guest)
                    
                    event_memberships = event_resource.get('event_memberships', [])
                    print(f"Event memberships: {len(event_memberships)}")
                
                print(f"Event {event_uri} has {len(invitees)} invitees total")
                
                for invitee_item in invitees:
                    try:
                        # Use full_event_data which has the complete event details with resource
                        if create_or_update_booking(invitee_item, full_event_data, integration, workspace):
                            count += 1
                            print(f"Successfully synced booking for invitee: {invitee_item.get('uri', 'unknown')}")
                    except Exception as e:
                        print(f"Error creating booking for invitee {invitee_item.get('uri', 'unknown')}: {str(e)}")
                        import traceback
                        traceback.print_exc()
                        continue
            except requests.RequestException as e:
                print(f"Error fetching invitees for event {event_uri}: {str(e)}")
                if 'invitees_response' in locals():
                    print(f"Response status: {invitees_response.status_code}")
                    print(f"Response text: {invitees_response.text[:500]}")
                continue
                
    except requests.RequestException as e:
        print(f"Failed to sync bookings: {str(e)}")
        import traceback
        traceback.print_exc()
        raise
    
    print(f"Sync completed. Total bookings synced: {count}")
    return count


def create_or_update_booking(
    invitee_data, event_data, integration, workspace, webhook_inner_payload=None
):
    """Create or update booking from Calendly data."""
    # Calendly API can return data in two formats:
    # 1. { "uri": "...", "resource": {...} } - from some endpoints
    # 2. { "uri": "...", "name": "...", "email": "...", ... } - from /scheduled_events/{uuid}/invitees
    invitee_uri = invitee_data.get('uri', '')
    
    # Get event URI - handle both formats
    if isinstance(event_data, dict):
        event_uri = event_data.get('uri', '')
        if not event_uri and 'resource' in event_data:
            event_uri = event_data.get('resource', {}).get('uri', '')
    else:
        event_uri = ''
    
    if not invitee_uri:
        print(f"Warning: Invitee data missing URI: {invitee_data}")
        return False
    
    if not event_uri:
        print(f"Warning: Event data missing URI: {event_data}")
        return False
    
    # Extract invitee data - handle both formats
    # If 'resource' key exists, use it; otherwise use the data directly
    if 'resource' in invitee_data:
        invitee = invitee_data.get('resource', {})
    else:
        # Data is already at top level (from /scheduled_events/{uuid}/invitees)
        invitee = invitee_data
    
    # Extract event data - handle both formats
    if isinstance(event_data, dict):
        if 'resource' in event_data:
            event = event_data.get('resource', {})
        else:
            event = event_data
    else:
        event = {}
    
    if not invitee:
        print(f"Warning: Invitee data is empty")
        return False
    
    if not event:
        print(f"Warning: Event data is empty")
        return False
    
    name = invitee.get('name', '')
    email = invitee.get('email', '')
    
    # For /scheduled_events/{uuid}/invitees, start_time/end_time are in the event, not invitee
    # Start with invitee, fallback to event
    start_time = invitee.get('start_time') or event.get('start_time')
    end_time = invitee.get('end_time') or event.get('end_time')
    
    timezone_str = invitee.get('timezone', 'UTC')
    if not timezone_str or timezone_str == 'UTC':
        # Try to get timezone from event if available
        pass
    
    # Get event type details - might be a URI string or a dict with uri
    event_type_uri = event.get('event_type', '')
    if isinstance(event_type_uri, dict):
        event_type_uri = event_type_uri.get('uri', '')
    event_type_name = event.get('name', '')
    
    # Determine mode (virtual or in-person)
    location = event.get('location', {})
    location_type = location.get('type', '')
    mode = 'virtual' if location_type == 'google_meet' or location_type == 'zoom' else 'in_person'
    
    # Get questions/answers
    questions_and_answers = invitee.get('questions_and_answers', [])
    notes = '\n'.join([f"{q.get('question', '')}: {q.get('answer', '')}" for q in questions_and_answers])
    
    # Get status
    status = 'scheduled'
    if invitee.get('canceled'):
        status = 'cancelled'
    elif invitee.get('rescheduled'):
        status = 'rescheduled'
    
    # Get meeting URLs
    meeting_url = invitee.get('meeting_url', '')
    cancel_url = invitee.get('cancel_url', '')
    reschedule_url = invitee.get('reschedule_url', '')

    webhook_tracking = None
    if isinstance(webhook_inner_payload, dict):
        wh_findings = _deep_collect_utm_tracking(webhook_inner_payload)
        webhook_tracking = _merge_tracking_findings(wh_findings)

    invitee_findings = _deep_collect_utm_tracking(invitee) if isinstance(invitee, dict) else []
    event_findings = _deep_collect_utm_tracking(event) if isinstance(event, dict) else []
    invitee_tracking_merged = _merge_tracking_findings(invitee_findings)
    event_tracking_merged = _merge_tracking_findings(event_findings)

    # During sync (no webhook), surface UTM/tracking when Calendly returns it on resources
    if webhook_inner_payload is None and (invitee_findings or event_findings):
        for path, blob in invitee_findings + event_findings:
            bjson = json.dumps(blob, default=str, indent=2)
            logger.info("Calendly sync UTM/tracking at %s:\n%s", path, bjson)
            _calendly_sync_stdout(f"UTM/tracking at {path}:\n{bjson}")

    raw_calendly_data = {
        'invitee': invitee_data,
        'event': event_data,
        'tracking': {
            'webhook': webhook_tracking,
            'invitee_api': invitee_tracking_merged,
            'event_api': event_tracking_merged,
        },
    }

    resolved_workspace_event = _resolve_workspace_event_from_utm_tracking(
        workspace,
        event_tracking_merged,
        invitee_tracking_merged,
        webhook_tracking,
    )

    # Only persist workspace Event name (utm_content); do not store Calendly meeting type as event_name
    event_name_display = (
        (resolved_workspace_event.name or "")
        if resolved_workspace_event is not None
        else ""
    )

    defaults = {
        'workspace': workspace,
        'calendly_event_uri': event_uri,
        'lead_name': name,
        'lead_email': email,
        'event_name': event_name_display,
        'start_time': start_time,
        'end_time': end_time,
        'timezone': timezone_str,
        'status': status,
        'source': 'calendly',
        'mode': mode,
        'notes': notes,
        'calendly_meeting_url': meeting_url,
        'calendly_cancel_url': cancel_url,
        'calendly_reschedule_url': reschedule_url,
        'raw_calendly_data': raw_calendly_data,
        'created_by': integration.user,
    }
    if event_type_uri:
        defaults['calendly_event_type_uri'] = event_type_uri
    if meeting_url:
        defaults['meeting_link'] = meeting_url
    if resolved_workspace_event is not None:
        defaults['workspace_event'] = resolved_workspace_event

    pending = None
    if email and event_type_uri:
        pending = (
            DemoBooking.objects.filter(
                workspace=workspace,
                lead_email__iexact=email,
                calendly_event_type_uri=event_type_uri,
                calendly_invitee_uri__isnull=True,
                calendly_event_uri__isnull=True,
            )
            .order_by('-created_at')
            .first()
        )

    if pending:
        for key, value in defaults.items():
            setattr(pending, key, value)
        pending.calendly_invitee_uri = invitee_uri
        pending.save()
        booking = pending
    else:
        booking, created = DemoBooking.objects.update_or_create(
            calendly_invitee_uri=invitee_uri,
            defaults=defaults,
        )

    if not booking.lead_id:
        try:
            from apps.leads.services.demo_booking_conversion import (
                maybe_auto_convert_demo_booking,
            )

            maybe_auto_convert_demo_booking(booking, integration.user)
        except Exception:
            pass
    
    return True


def handle_invitee_created(data):
    """Handle invitee.created webhook event."""
    payload_json = json.dumps(data, default=str, indent=2)
    logger.info("Calendly invitee.created webhook payload:\n%s", payload_json)
    _calendly_webhook_stdout(f"invitee.created webhook payload:\n{payload_json}")

    invitee_uri = data.get('uri', '')
    event_uri = data.get('event', '')
    organization = data.get('organization', '')

    logger.info(
        "Calendly invitee.created: invitee_uri=%s event_uri=%s organization=%s",
        invitee_uri,
        event_uri,
        organization,
    )
    _calendly_webhook_stdout(
        f"invitee.created: invitee_uri={invitee_uri} event_uri={event_uri} "
        f"organization={organization}"
    )

    if not invitee_uri or not event_uri:
        logger.warning(
            "Calendly invitee.created: missing invitee or event URI in payload"
        )
        _calendly_webhook_stdout("invitee.created ABORT: missing invitee_uri or event_uri")
        return

    # Find integration by organization
    from apps.integrations.services.credential_resolver import resolve_calendly_by_organization

    integration = resolve_calendly_by_organization(organization)

    if not integration:
        logger.warning(
            "Calendly invitee.created: no active integration for organization=%s",
            organization,
        )
        _calendly_webhook_stdout(
            f"invitee.created ABORT: no active integration for organization={organization!r}"
        )
        return

    # Fetch full invitee and event data
    headers = {'Authorization': f'Bearer {integration.access_token}'}

    try:
        invitee_response = requests.get(
            invitee_uri, headers=headers, timeout=_CALENDLY_HTTP_TIMEOUT
        )
        event_response = requests.get(
            event_uri, headers=headers, timeout=_CALENDLY_HTTP_TIMEOUT
        )

        logger.info(
            "Calendly invitee.created API: invitee HTTP %s, event HTTP %s",
            invitee_response.status_code,
            event_response.status_code,
        )
        _calendly_webhook_stdout(
            f"invitee.created API: invitee HTTP {invitee_response.status_code}, "
            f"event HTTP {event_response.status_code}"
        )

        if invitee_response.status_code != 200:
            body_preview = invitee_response.text[:4000]
            logger.warning(
                "Calendly invitee.created: invitee fetch failed body (truncated): %s",
                body_preview,
            )
            _calendly_webhook_stdout(f"invitee.created invitee error body:\n{body_preview}")

        if event_response.status_code != 200:
            body_preview = event_response.text[:4000]
            logger.warning(
                "Calendly invitee.created: event fetch failed body (truncated): %s",
                body_preview,
            )
            _calendly_webhook_stdout(f"invitee.created event error body:\n{body_preview}")

        if invitee_response.status_code == 200 and event_response.status_code == 200:
            invitee_body = invitee_response.json()
            event_body = event_response.json()
            invitee_resource = invitee_body.get('resource', {})
            event_resource = event_body.get('resource', {})

            logger.info(
                "Calendly invitee.created: invitee resource keys=%s",
                list(invitee_resource.keys()),
            )
            logger.info(
                "Calendly invitee.created: event resource keys=%s",
                list(event_resource.keys()),
            )
            invitee_dump = json.dumps(invitee_body, default=str, indent=2)
            event_dump = json.dumps(event_body, default=str, indent=2)
            logger.info(
                "Calendly invitee.created: full invitee API JSON:\n%s", invitee_dump
            )
            logger.info(
                "Calendly invitee.created: full event API JSON:\n%s", event_dump
            )
            _calendly_webhook_stdout(f"invitee.created full invitee API JSON:\n{invitee_dump}")
            _calendly_webhook_stdout(f"invitee.created full event API JSON:\n{event_dump}")

            invitee_data = {'resource': invitee_resource}
            event_data = {'resource': event_resource}

            ok = create_or_update_booking(
                invitee_data,
                event_data,
                integration,
                integration.workspace,
                webhook_inner_payload=data,
            )
            logger.info("Calendly invitee.created: create_or_update_booking ok=%s", ok)
            _calendly_webhook_stdout(f"invitee.created: create_or_update_booking ok={ok}")
    except requests.RequestException as e:
        logger.exception("Calendly invitee.created: request failed: %s", e)
        _calendly_webhook_stdout(f"invitee.created ERROR (request): {e}")
        print(f"Failed to handle invitee.created: {str(e)}")


def handle_invitee_canceled(data):
    """Handle invitee.canceled webhook event."""
    payload_json = json.dumps(data, default=str, indent=2)
    logger.info("Calendly invitee.canceled webhook payload:\n%s", payload_json)
    _calendly_webhook_stdout(f"invitee.canceled webhook payload:\n{payload_json}")

    invitee_uri = data.get('uri', '')
    event_uri = data.get('event', '')
    organization = data.get('organization', '')

    logger.info(
        "Calendly invitee.canceled: invitee_uri=%s event_uri=%s organization=%s",
        invitee_uri,
        event_uri,
        organization,
    )
    _calendly_webhook_stdout(
        f"invitee.canceled: invitee_uri={invitee_uri} event_uri={event_uri} "
        f"organization={organization}"
    )

    if not invitee_uri:
        logger.warning("Calendly invitee.canceled: missing invitee URI in payload")
        _calendly_webhook_stdout("invitee.canceled ABORT: missing invitee_uri")
        return

    booking = DemoBooking.objects.filter(calendly_invitee_uri=invitee_uri).first()
    if booking:
        booking.status = 'cancelled'
        booking.save()
        logger.info(
            "Calendly invitee.canceled: updated booking id=%s to cancelled",
            booking.pk,
        )
        _calendly_webhook_stdout(
            f"invitee.canceled: booking id={booking.pk} marked cancelled"
        )
    else:
        logger.warning(
            "Calendly invitee.canceled: no DemoBooking for invitee_uri=%s",
            invitee_uri,
        )
        _calendly_webhook_stdout(
            f"invitee.canceled: no local booking for invitee_uri={invitee_uri}"
        )


def handle_invitee_updated(data):
    """Handle invitee.updated webhook event."""
    payload_json = json.dumps(data, default=str, indent=2)
    logger.info("Calendly invitee.updated webhook payload:\n%s", payload_json)
    _calendly_webhook_stdout(f"invitee.updated webhook payload:\n{payload_json}")

    invitee_uri = data.get('uri', '')
    event_uri = data.get('event', '')
    organization = data.get('organization', '')

    logger.info(
        "Calendly invitee.updated: invitee_uri=%s event_uri=%s organization=%s",
        invitee_uri,
        event_uri,
        organization,
    )
    _calendly_webhook_stdout(
        f"invitee.updated: invitee_uri={invitee_uri} event_uri={event_uri} "
        f"organization={organization}"
    )

    if not invitee_uri or not event_uri:
        logger.warning(
            "Calendly invitee.updated: missing invitee or event URI in payload"
        )
        _calendly_webhook_stdout("invitee.updated ABORT: missing invitee_uri or event_uri")
        return

    from apps.integrations.services.credential_resolver import resolve_calendly_by_organization

    integration = resolve_calendly_by_organization(organization)

    if not integration:
        logger.warning(
            "Calendly invitee.updated: no active integration for organization=%s",
            organization,
        )
        _calendly_webhook_stdout(
            f"invitee.updated ABORT: no active integration for organization={organization!r}"
        )
        return

    headers = {'Authorization': f'Bearer {integration.access_token}'}

    try:
        invitee_response = requests.get(
            invitee_uri, headers=headers, timeout=_CALENDLY_HTTP_TIMEOUT
        )
        event_response = requests.get(
            event_uri, headers=headers, timeout=_CALENDLY_HTTP_TIMEOUT
        )

        logger.info(
            "Calendly invitee.updated API: invitee HTTP %s, event HTTP %s",
            invitee_response.status_code,
            event_response.status_code,
        )
        _calendly_webhook_stdout(
            f"invitee.updated API: invitee HTTP {invitee_response.status_code}, "
            f"event HTTP {event_response.status_code}"
        )

        if invitee_response.status_code != 200:
            body_preview = invitee_response.text[:4000]
            logger.warning(
                "Calendly invitee.updated: invitee fetch failed body (truncated): %s",
                body_preview,
            )
            _calendly_webhook_stdout(f"invitee.updated invitee error body:\n{body_preview}")

        if event_response.status_code != 200:
            body_preview = event_response.text[:4000]
            logger.warning(
                "Calendly invitee.updated: event fetch failed body (truncated): %s",
                body_preview,
            )
            _calendly_webhook_stdout(f"invitee.updated event error body:\n{body_preview}")

        if invitee_response.status_code == 200 and event_response.status_code == 200:
            invitee_body = invitee_response.json()
            event_body = event_response.json()
            invitee_resource = invitee_body.get('resource', {})
            event_resource = event_body.get('resource', {})

            logger.info(
                "Calendly invitee.updated: invitee resource keys=%s",
                list(invitee_resource.keys()),
            )
            logger.info(
                "Calendly invitee.updated: event resource keys=%s",
                list(event_resource.keys()),
            )
            invitee_dump = json.dumps(invitee_body, default=str, indent=2)
            event_dump = json.dumps(event_body, default=str, indent=2)
            logger.info(
                "Calendly invitee.updated: full invitee API JSON:\n%s", invitee_dump
            )
            logger.info(
                "Calendly invitee.updated: full event API JSON:\n%s", event_dump
            )
            _calendly_webhook_stdout(f"invitee.updated full invitee API JSON:\n{invitee_dump}")
            _calendly_webhook_stdout(f"invitee.updated full event API JSON:\n{event_dump}")

            invitee_data = {'resource': invitee_resource}
            event_data = {'resource': event_resource}

            ok = create_or_update_booking(
                invitee_data,
                event_data,
                integration,
                integration.workspace,
                webhook_inner_payload=data,
            )
            logger.info("Calendly invitee.updated: create_or_update_booking ok=%s", ok)
            _calendly_webhook_stdout(f"invitee.updated: create_or_update_booking ok={ok}")
    except requests.RequestException as e:
        logger.exception("Calendly invitee.updated: request failed: %s", e)
        _calendly_webhook_stdout(f"invitee.updated ERROR (request): {e}")
        print(f"Failed to handle invitee.updated: {str(e)}")

