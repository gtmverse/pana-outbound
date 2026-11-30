import json
import logging
import requests

from apps.integrations.services.credential_resolver import resolve_teams_auth

logger = logging.getLogger(__name__)

TEAMS_API_BASE = "https://graph.microsoft.com/v1.0"


def _teams_get(access_token, endpoint, params=None):
    """
    GET helper for Microsoft Graph API calls.
    Returns (data dict, error_message).
    """
    url = f"{TEAMS_API_BASE}/{endpoint}"
    headers = {"Authorization": f"Bearer {access_token}"}
    try:
        resp = requests.get(url, headers=headers, params=params or {}, timeout=15)
        if resp.status_code not in (200, 201):
            return None, resp.text or f"HTTP {resp.status_code}"
        return resp.json(), None
    except Exception as e:
        return None, str(e)


def _teams_post(access_token, endpoint, json_body=None):
    """
    POST helper for Microsoft Graph API calls (JSON body).
    Returns (data dict, error_message).
    """
    url = f"{TEAMS_API_BASE}/{endpoint}"
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json; charset=utf-8",
    }
    try:
        resp = requests.post(url, headers=headers, json=json_body or {}, timeout=15)
        if resp.status_code not in (200, 201):
            return None, resp.text or f"HTTP {resp.status_code}"
        return resp.json(), None
    except Exception as e:
        return None, str(e)


def list_joined_teams(workspace_id):
    """
    Fetch all teams the connected user has joined.
    Returns (list of team dicts, error_message).
    """
    adapter = resolve_teams_auth(workspace_id)
    if not adapter or not adapter.access_token:
        return None, "Missing Teams access token"

    data, err = _teams_get(adapter.access_token, "me/joinedTeams")
    if err:
        return None, err
    
    return data.get("value", []), None


def list_channels(workspace_id, team_id):
    """
    Fetch all channels for a given team.
    Returns (list of channel dicts, error_message).
    """
    adapter = resolve_teams_auth(workspace_id)
    if not adapter or not adapter.access_token:
        return None, "Missing Teams access token"
    
    if not team_id:
        return None, "team_id is required"

    data, err = _teams_get(adapter.access_token, f"teams/{team_id}/channels")
    if err:
        return None, err
    
    return data.get("value", []), None


def send_message(workspace_id, team_id, channel_id, adaptive_card: dict):
    """
    Post an Adaptive Card message to a specific Teams channel.
    Returns (data dict, error_message).
    """
    adapter = resolve_teams_auth(workspace_id)
    if not adapter or not adapter.access_token:
        return None, "Missing Teams access token"
    
    if not team_id or not channel_id:
        return None, "team_id and channel_id are required"
    if not adaptive_card:
        return None, "adaptive_card is required"

    # Microsoft Graph expects Adaptive Cards to be sent as attachments
    body = {
        "body": {
            "contentType": "html",
            "content": '<attachment id="card"></attachment>'
        },
        "attachments": [
            {
                "id": "card",
                "contentType": "application/vnd.microsoft.card.adaptive",
                "content": json.dumps(adaptive_card)
            }
        ]
    }
    
    endpoint = f"teams/{team_id}/channels/{channel_id}/messages"
    data, err = _teams_post(adapter.access_token, endpoint, json_body=body)
    
    if err:
        logger.warning("Teams send_message failed for channel %s: %s", channel_id, err)
        return None, err
    
    return data, None
