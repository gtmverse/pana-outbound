import hashlib
import hmac
import logging
import time

import requests
from urllib.parse import urlencode
from django.conf import settings

logger = logging.getLogger(__name__)

# Slack OAuth
SLACK_AUTH_BASE = "https://slack.com/oauth/v2/authorize"
SLACK_TOKEN_URL = "https://slack.com/api/oauth.v2.access"
SLACK_API_BASE = "https://slack.com/api"

# Marketplace review rejects scopes that no shipped feature uses, so this list
# stays minimal: channels:read, groups:read and users:read were dropped because
# nothing reachable in the product calls conversations.list or users.list.
SLACK_DEFAULT_SCOPES = [
    "chat:write",
    # Post to a public channel the bot has not joined. Without this, every
    # send to a channel nobody invited the bot into fails with not_in_channel.
    "chat:write.public",
    # Supplies default_channel: the installer picks the destination during the
    # OAuth flow and it comes back on the token response.
    "incoming-webhook",
]

SLACK_SIGNATURE_VERSION = "v0"
SLACK_TIMESTAMP_TOLERANCE_SECONDS = 60 * 5


def get_client_id():
    return (getattr(settings, "SLACK_CLIENT_ID", None) or "").strip()


def get_client_secret():
    return (getattr(settings, "SLACK_CLIENT_SECRET", None) or "").strip()


def get_signing_secret():
    return (getattr(settings, "SLACK_SIGNING_SECRET", None) or "").strip()


def generate_auth_url(redirect_uri, state, scopes=None):
    """Build Slack OAuth V2 authorization URL."""
    client_id = get_client_id()
    if not client_id:
        return None
    scope_list = scopes or SLACK_DEFAULT_SCOPES
    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "scope": ",".join(scope_list),
        "state": state,
    }
    return f"{SLACK_AUTH_BASE}?{urlencode(params)}"


def exchange_code_for_tokens(code, redirect_uri):
    """
    Exchange authorization code for access token.
    Returns (data dict, error_message). data has access_token, bot_user_id, etc.
    """
    client_id = get_client_id()
    client_secret = get_client_secret()
    if not client_id or not client_secret:
        return None, "Slack credentials not configured"

    payload = {
        "client_id": client_id,
        "client_secret": client_secret,
        "code": code,
        "redirect_uri": redirect_uri,
    }
    try:
        resp = requests.post(
            SLACK_TOKEN_URL,
            data=payload,
            timeout=15,
        )
        if resp.status_code != 200:
            return None, resp.text or f"HTTP {resp.status_code}"
        data = resp.json()
        if not data.get("ok"):
            return None, data.get("error") or "Slack token exchange failed"
        return data, None
    except Exception as e:
        return None, str(e)


# ---------------------------------------------------------------------------
# Internal HTTP helpers
# ---------------------------------------------------------------------------

def _slack_post(access_token, endpoint, json_body=None):
    """
    POST helper for Slack Web API calls (JSON body).
    Returns (data dict, error_message).
    """
    url = f"{SLACK_API_BASE}/{endpoint}"
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json; charset=utf-8",
    }
    try:
        resp = requests.post(url, headers=headers, json=json_body or {}, timeout=15)
        if resp.status_code != 200:
            return None, resp.text or f"HTTP {resp.status_code}"
        data = resp.json()
        if not data.get("ok"):
            return None, data.get("error") or f"Slack API error on {endpoint}"
        return data, None
    except Exception as e:
        return None, str(e)


# ---------------------------------------------------------------------------
# Messaging
# ---------------------------------------------------------------------------

def send_message(access_token, channel, text, blocks=None, thread_ts=None):
    """
    Post a message to a Slack channel via chat.postMessage.
    Returns (data dict, error_message). data includes 'ts' of the posted message.
    """
    if not access_token:
        return None, "Missing access token"
    if not channel:
        return None, "channel is required"
    if not text and not blocks:
        return None, "text or blocks is required"

    body = {"channel": channel}
    if text:
        body["text"] = text
    if blocks:
        body["blocks"] = blocks
    if thread_ts:
        body["thread_ts"] = thread_ts

    data, err = _slack_post(access_token, "chat.postMessage", json_body=body)
    if err:
        logger.warning("Slack send_message failed for channel %s: %s", channel, err)
        return None, err
    return data, None


# ---------------------------------------------------------------------------
# Inbound request signature verification
# ---------------------------------------------------------------------------

def _verify_slack_signature_raw(secret, timestamp, request_body, signature_header):
    """Verify Slack v0 request signature (HMAC-SHA256 of versioned base string)."""
    if not secret or not timestamp or not signature_header:
        return False

    try:
        ts = int(timestamp)
    except (TypeError, ValueError):
        return False

    if abs(time.time() - ts) > SLACK_TIMESTAMP_TOLERANCE_SECONDS:
        logger.warning("Slack signature rejected: timestamp outside tolerance window")
        return False

    if isinstance(request_body, bytes):
        body_str = request_body.decode("utf-8", errors="replace")
    else:
        body_str = str(request_body)

    base_string = f"{SLACK_SIGNATURE_VERSION}:{timestamp}:{body_str}"
    digest = hmac.new(secret.encode(), base_string.encode(), hashlib.sha256).hexdigest()
    expected = f"{SLACK_SIGNATURE_VERSION}={digest}"
    return hmac.compare_digest(expected, signature_header)


def verify_slack_signature(request, secret=None):
    """
    Verify an inbound Slack HTTP request using X-Slack-Signature / X-Slack-Request-Timestamp.

    When no signing secret is configured, allow only in DEBUG (local dev).
    """
    secret = (secret or get_signing_secret() or "").strip()
    if not secret:
        if settings.DEBUG:
            logger.warning("Slack webhook: no signing secret configured; allowing in DEBUG only")
            return True
        logger.error("Slack webhook rejected: SLACK_SIGNING_SECRET not configured")
        return False

    timestamp = request.headers.get("X-Slack-Request-Timestamp")
    signature = request.headers.get("X-Slack-Signature")
    if not timestamp or not signature:
        logger.warning("Slack webhook: missing signature headers")
        return False

    if _verify_slack_signature_raw(secret, timestamp, request.body, signature):
        return True

    logger.warning("Slack webhook: signature verification failed")
    return False


# ---------------------------------------------------------------------------
# Event handling
# ---------------------------------------------------------------------------

def _revoke_connection(connection, reason):
    """
    Mark a connection disconnected after Slack tells us the token is gone.

    Without this the card keeps showing "Connected" and every notification
    retries against a dead token.
    """
    if connection is None:
        logger.warning("Slack %s received but no connection to disconnect", reason)
        return False

    from apps.integrations.services.connection_service import mark_disconnected

    try:
        mark_disconnected(connection)
    except Exception:
        logger.exception(
            "Slack %s: failed to disconnect connection %s",
            reason,
            getattr(connection, "id", None),
        )
        return False

    logger.info(
        "Slack %s: disconnected connection %s for workspace %s",
        reason,
        getattr(connection, "id", None),
        getattr(connection, "workspace_id", None),
    )
    return True


def handle_event_payload(workspace, payload, connection=None):
    """
    Process a Slack Events API payload.

    Handles the url_verification handshake and dispatches event_callback
    payloads by event type. Unknown event types are logged and ignored.
    Returns a dict suitable for use as an HTTP response body.
    """
    if not isinstance(payload, dict):
        return {"status": "ignored", "reason": "invalid payload"}

    event_kind = payload.get("type")

    if event_kind == "url_verification":
        return {"challenge": payload.get("challenge", "")}

    if event_kind != "event_callback":
        logger.info("Slack event ignored: unsupported top-level type %s", event_kind)
        return {"status": "ignored", "reason": f"unsupported type {event_kind}"}

    event = payload.get("event") or {}
    event_type = event.get("type")

    handled = False
    if event_type == "app_uninstalled":
        handled = _revoke_connection(connection, "app_uninstalled")
    elif event_type == "tokens_revoked":
        # Only the bot token matters — we never request user token scopes, so a
        # payload listing nothing under "bot" leaves our connection usable.
        if (event.get("tokens") or {}).get("bot"):
            handled = _revoke_connection(connection, "tokens_revoked")
        else:
            logger.info(
                "Slack event: tokens_revoked with no bot token for workspace %s",
                getattr(workspace, "id", None),
            )
    elif event_type == "team_join":
        logger.info("Slack event: team_join for workspace %s", getattr(workspace, "id", None))
        handled = True
    elif event_type == "channel_created":
        logger.info("Slack event: channel_created for workspace %s", getattr(workspace, "id", None))
        handled = True
    elif event_type == "message":
        if not event.get("subtype"):
            logger.info("Slack event: message for workspace %s", getattr(workspace, "id", None))
            handled = True
    else:
        logger.info("Slack event: unhandled event_type %s", event_type)

    return {"status": "ok", "handled": handled, "event_type": event_type}


def handle_event(connection, payload):
    """
    Entry point matching provider.py's call signature.
    Derives workspace from the connection and delegates to handle_event_payload.
    """
    workspace = getattr(connection, "workspace", None)
    return handle_event_payload(workspace, payload, connection=connection)