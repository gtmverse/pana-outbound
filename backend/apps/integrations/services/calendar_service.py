import time
import uuid
import requests
from datetime import timedelta
from django.conf import settings
from django.utils import timezone
from zoneinfo import ZoneInfo


class GoogleCalendarApiError(Exception):
    """Raised when Google Calendar API returns a non-success response."""

    def __init__(self, message, *, status_code=None, google_response=None):
        super().__init__(message)
        self.status_code = status_code
        self.google_response = google_response or ""


class CalendarService:
    """Service for interacting with Google Calendar API."""

    GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
    GOOGLE_CALENDAR_API = 'https://www.googleapis.com/calendar/v3'

    @staticmethod
    def _google_oauth_configured() -> bool:
        client_id = (getattr(settings, "GOOGLE_OAUTH_CLIENT_ID", None) or "").strip()
        client_secret = (
            getattr(settings, "GOOGLE_OAUTH_CLIENT_SECRET", None) or ""
        ).strip()
        return bool(client_id and client_secret)

    @staticmethod
    def _parse_google_error_response(response) -> str:
        try:
            body = response.json()
        except Exception:
            return getattr(response, "text", None) or "Unknown Google Calendar error"
        if not isinstance(body, dict):
            return str(body)
        err = body.get("error")
        if isinstance(err, dict):
            return (
                err.get("message")
                or err.get("status")
                or str(err.get("errors", err))
            )
        return body.get("message") or body.get("error_description") or str(body)

    @staticmethod
    def _raise_for_google_response(response, prefix="Google Calendar API error"):
        if response.ok:
            return
        detail = CalendarService._parse_google_error_response(response)
        raise GoogleCalendarApiError(
            f"{prefix}: {detail}",
            status_code=getattr(response, "status_code", None),
            google_response=getattr(response, "text", None) or "",
        )

    @staticmethod
    def _google_event_times(start_dt, end_dt, timezone_name="UTC"):
        """
        Naive dateTime strings + timeZone for Google Calendar API.
        Converts aware datetimes into the requested IANA zone.
        """
        tz_name = (timezone_name or "UTC").strip() or "UTC"
        try:
            tz = ZoneInfo(tz_name)
        except Exception:
            tz = ZoneInfo("UTC")
            tz_name = "UTC"

        if timezone.is_aware(start_dt):
            start_dt = start_dt.astimezone(tz)
        if timezone.is_aware(end_dt):
            end_dt = end_dt.astimezone(tz)

        return (
            start_dt.strftime("%Y-%m-%dT%H:%M:%S"),
            end_dt.strftime("%Y-%m-%dT%H:%M:%S"),
            tz_name,
        )

    @staticmethod
    def _dt_to_google_datetime(dt):
        """Use with top-level timeZone in API payload (naive times interpreted in that zone)."""
        if dt is None:
            return None
        if timezone.is_aware(dt):
            return dt.isoformat()
        return dt.strftime("%Y-%m-%dT%H:%M:%S")

    @staticmethod
    def exchange_code_for_tokens(code, redirect_uri):
        """
        Exchange Google authorization code for access and refresh tokens.
        
        Args:
            code: Authorization code from OAuth callback
            redirect_uri: The redirect URI used in the OAuth flow
            
        Returns:
            dict: Token response containing access_token, refresh_token, expires_in, etc.
        """
        try:
            response = requests.post(
                CalendarService.GOOGLE_TOKEN_URL,
                data={
                    'code': code,
                    'client_id': settings.GOOGLE_OAUTH_CLIENT_ID,
                    'client_secret': settings.GOOGLE_OAUTH_CLIENT_SECRET,
                    'redirect_uri': redirect_uri,
                    'grant_type': 'authorization_code'
                },
                headers={'Content-Type': 'application/x-www-form-urlencoded'},
                timeout=30,
            )
            response.raise_for_status()
            return response.json()
        except requests.exceptions.RequestException as e:
            raise Exception(f"Failed to exchange code for tokens: {str(e)}")
    
    @staticmethod
    def refresh_access_token(refresh_token):
        """
        Refresh Google access token using refresh token.
        
        Args:
            refresh_token: The refresh token
            
        Returns:
            dict: New token response with access_token and expires_in
        """
        try:
            response = requests.post(
                CalendarService.GOOGLE_TOKEN_URL,
                data={
                    'refresh_token': refresh_token,
                    'client_id': settings.GOOGLE_OAUTH_CLIENT_ID,
                    'client_secret': settings.GOOGLE_OAUTH_CLIENT_SECRET,
                    'grant_type': 'refresh_token'
                },
                headers={'Content-Type': 'application/x-www-form-urlencoded'},
                timeout=30,
            )
            response.raise_for_status()
            return response.json()
        except requests.exceptions.RequestException as e:
            raise Exception(f"Failed to refresh access token: {str(e)}")
    
    @staticmethod
    def ensure_valid_token(oauth_token, force_refresh=False):
        """
        Ensure the OAuth token is valid, refresh if expired or force_refresh is True.
        
        Args:
            oauth_token: Connection-backed token adapter from resolve_google_oauth_token
            force_refresh: Whether to force a token refresh regardless of expiration
            
        Returns:
            str: Valid access token
        """
        # Check if token is expired (with 5 minute buffer) or if refresh is forced
        if force_refresh or oauth_token.expires_at <= timezone.now() + timedelta(minutes=5):
            rt = oauth_token.refresh_token
            if not rt:
                raise Exception(
                    "Google Calendar refresh token is missing. "
                    "Reconnect Google Calendar under Settings → Integrations."
                )
            print(f"[DEBUG] Refreshing token for {oauth_token.user.email} (forced: {force_refresh})")
            new_tokens = CalendarService.refresh_access_token(rt)
            
            # Update the token in database
            oauth_token.access_token_encrypted = new_tokens['access_token']
            oauth_token.expires_at = timezone.now() + timedelta(seconds=new_tokens['expires_in'])
            oauth_token.save()
        
        return oauth_token.access_token
    
    @staticmethod
    def _conference_create_request():
        return {
            "createRequest": {
                "requestId": str(uuid.uuid4()),
                "conferenceSolutionKey": {"type": "hangoutsMeet"},
            }
        }

    @staticmethod
    def _poll_meet_link_if_pending(access_token, event_payload, url_base):
        meet_link = CalendarService._extract_meet_link(event_payload)
        if meet_link:
            return meet_link, event_payload
        status_val = (event_payload.get("conferenceData") or {}).get("status", "")
        event_id = event_payload.get("id")
        if status_val != "pending" or not event_id:
            return meet_link, event_payload
        headers = {"Authorization": f"Bearer {access_token}"}
        for _ in range(3):
            time.sleep(0.5)
            get_resp = requests.get(
                f"{url_base}/{event_id}",
                headers=headers,
                timeout=30,
            )
            if get_resp.ok:
                event_payload = get_resp.json()
                meet_link = CalendarService._extract_meet_link(event_payload)
                if meet_link:
                    break
        return meet_link, event_payload

    @staticmethod
    def create_calendar_event(access_token, event_data, include_google_meet=False):
        """
        Create an event in Google Calendar.
        
        Args:
            access_token: Valid Google access token
            event_data: Dict containing event information from Event model
            
        Returns:
            dict: Google Calendar event response with event ID
        """
        url = f'{CalendarService.GOOGLE_CALENDAR_API}/calendars/primary/events'
        headers = {
            'Authorization': f'Bearer {access_token}',
            'Content-Type': 'application/json'
        }
        params = {}
        
        # Format location string
        location_parts = [
            event_data.get('venue_name', ''),
            event_data.get('address', ''),
            event_data.get('city', ''),
            event_data.get('country', '')
        ]
        location = ', '.join([part for part in location_parts if part])
        
        # Prepare payload according to Google Calendar API
        payload = {
            'summary': event_data['name'],
            'description': event_data.get('description', ''),
            'start': {
                'dateTime': event_data['start_date'],
                'timeZone': event_data.get('timezone', 'UTC')
            },
            'end': {
                'dateTime': event_data['end_date'],
                'timeZone': event_data.get('timezone', 'UTC')
            },
            'location': location,
            'reminders': {
                'useDefault': False,
                'overrides': [
                    {'method': 'email', 'minutes': 24 * 60},  # 1 day before
                    {'method': 'popup', 'minutes': 30}  # 30 minutes before
                ]
            }
        }
        
        if event_data.get('online_meeting_enabled'):
            params['conferenceDataVersion'] = 1
            payload['conferenceData'] = {
                'createRequest': {
                    'requestId': str(uuid.uuid4()),
                    'conferenceSolutionKey': {'type': 'hangoutsMeet'},
                }
            }

        # Add attendees if available
        if event_data.get('invited_users'):
            attendees = []
            for email in event_data['invited_users']:
                if isinstance(email, str) and '@' in email:
                    attendees.append({'email': email})
            if attendees:
                payload['attendees'] = attendees

        params = {}
        if include_google_meet:
            params['conferenceDataVersion'] = 1
            payload['conferenceData'] = CalendarService._conference_create_request()
        
        try:
            response = requests.post(url, headers=headers, json=payload, params=params, timeout=30)
            if not response.ok:
                print(f"[ERROR] Google API Error Response: {response.text}")
            response.raise_for_status()
            event_payload = response.json()
            if include_google_meet:
                meet_link, event_payload = CalendarService._poll_meet_link_if_pending(
                    access_token, event_payload, url
                )
                if meet_link:
                    event_payload['meeting_link'] = meet_link
            return event_payload
        except requests.exceptions.RequestException as e:
            error_detail = ""
            if e.response is not None:
                error_detail = f" - Response: {e.response.text}"
            raise Exception(f"Failed to create Google Calendar event: {str(e)}{error_detail}")
    
    @staticmethod
    def update_calendar_event(
        access_token, calendar_event_id, event_data, include_google_meet=False
    ):
        """
        Update an existing event in Google Calendar.
        
        Args:
            access_token: Valid Google access token
            calendar_event_id: Google Calendar event ID
            event_data: Updated event information
            
        Returns:
            dict: Updated Google Calendar event response
        """
        url = f'{CalendarService.GOOGLE_CALENDAR_API}/calendars/primary/events/{calendar_event_id}'
        headers = {
            'Authorization': f'Bearer {access_token}',
            'Content-Type': 'application/json'
        }
        params = {}
        
        # Format location string
        location_parts = [
            event_data.get('venue_name', ''),
            event_data.get('address', ''),
            event_data.get('city', ''),
            event_data.get('country', '')
        ]
        location = ', '.join([part for part in location_parts if part])
        
        payload = {
            'summary': event_data['name'],
            'description': event_data.get('description', ''),
            'start': {
                'dateTime': event_data['start_date'],
                'timeZone': event_data.get('timezone', 'UTC')
            },
            'end': {
                'dateTime': event_data['end_date'],
                'timeZone': event_data.get('timezone', 'UTC')
            },
            'location': location
        }

        params = {}
        if include_google_meet:
            get_resp = requests.get(url, headers=headers, timeout=30)
            if get_resp.ok:
                existing = get_resp.json()
                if CalendarService._extract_meet_link(existing):
                    include_google_meet = False
            if include_google_meet:
                params['conferenceDataVersion'] = 1
                payload['conferenceData'] = CalendarService._conference_create_request()
        
        if event_data.get('online_meeting_enabled'):
            params['conferenceDataVersion'] = 1
            payload['conferenceData'] = {
                'createRequest': {
                    'requestId': str(uuid.uuid4()),
                    'conferenceSolutionKey': {'type': 'hangoutsMeet'},
                }
            }

        try:
            response = requests.patch(url, headers=headers, json=payload, params=params, timeout=30)
            if not response.ok:
                print(f"[ERROR] Google API Error Response: {response.text}")
            response.raise_for_status()
            event_payload = response.json()
            if include_google_meet:
                meet_link, event_payload = CalendarService._poll_meet_link_if_pending(
                    access_token,
                    event_payload,
                    f'{CalendarService.GOOGLE_CALENDAR_API}/calendars/primary/events',
                )
                if meet_link:
                    event_payload['meeting_link'] = meet_link
            return event_payload
        except requests.exceptions.RequestException as e:
            error_detail = ""
            if e.response is not None:
                error_detail = f" - Response: {e.response.text}"
            raise Exception(f"Failed to update Google Calendar event: {str(e)}{error_detail}")
    
    @staticmethod
    def delete_calendar_event(access_token, calendar_event_id):
        """
        Delete an event from Google Calendar.
        
        Args:
            access_token: Valid Google access token
            calendar_event_id: Google Calendar event ID
            
        Returns:
            bool: True if deleted successfully
        """
        url = f'{CalendarService.GOOGLE_CALENDAR_API}/calendars/primary/events/{calendar_event_id}'
        headers = {
            'Authorization': f'Bearer {access_token}'
        }
        
        try:
            response = requests.delete(url, headers=headers, timeout=30)
            response.raise_for_status()
            return True
        except requests.exceptions.HTTPError as e:
            if e.response.status_code == 404:
                # Event already deleted, consider it success
                return True
            raise Exception(f"Failed to delete Google Calendar event: {str(e)}")

    @staticmethod
    def get_workspace_google_token(workspace, user):
        """OAuth token for workspace Google Calendar (Connection-only)."""
        from apps.integrations.services.credential_resolver import resolve_google_oauth_token

        return resolve_google_oauth_token(workspace, user)

    @staticmethod
    def _extract_meet_link(event_payload):
        conference = event_payload.get("conferenceData") or {}
        for ep in conference.get("entryPoints", []):
            if ep.get("entryPointType") == "video":
                uri = ep.get("uri", "")
                if uri:
                    return uri
        hangout = event_payload.get("hangoutLink")
        return hangout or ""

    @staticmethod
    def create_demo_event_with_meet(
        access_token,
        title,
        start_dt,
        end_dt,
        attendee_email,
        description="",
        timezone_name="UTC",
    ):
        """
        Create a Google Calendar event with a Google Meet link.

        Returns dict with calendar_event_id, meeting_link, html_link.
        """
        url = f"{CalendarService.GOOGLE_CALENDAR_API}/calendars/primary/events"
        headers = {
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
        }
        params = {"conferenceDataVersion": 1, "sendUpdates": "all"}

        start_iso, end_iso, tz_name = CalendarService._google_event_times(
            start_dt, end_dt, timezone_name
        )

        payload = {
            "summary": title,
            "description": description,
            "start": {"dateTime": start_iso, "timeZone": tz_name},
            "end": {"dateTime": end_iso, "timeZone": tz_name},
            "attendees": [{"email": attendee_email}],
            "conferenceData": {
                "createRequest": {
                    "requestId": str(uuid.uuid4()),
                    "conferenceSolutionKey": {"type": "hangoutsMeet"},
                }
            },
        }

        response = requests.post(
            url, headers=headers, json=payload, params=params, timeout=30
        )
        CalendarService._raise_for_google_response(
            response, prefix="Failed to create Google Calendar demo event"
        )
        event = response.json()

        meet_link = CalendarService._extract_meet_link(event)
        if not meet_link:
            status_val = (event.get("conferenceData") or {}).get("status", "")
            event_id = event.get("id")
            if status_val == "pending" and event_id:
                for _ in range(3):
                    time.sleep(0.5)
                    get_resp = requests.get(
                        f"{url}/{event_id}",
                        headers={"Authorization": f"Bearer {access_token}"},
                        timeout=30,
                    )
                    if get_resp.ok:
                        event = get_resp.json()
                        meet_link = CalendarService._extract_meet_link(event)
                        if meet_link:
                            break

        return {
            "calendar_event_id": event.get("id", ""),
            "meeting_link": meet_link,
            "html_link": event.get("htmlLink", ""),
        }

    @staticmethod
    def update_demo_event_with_meet(
        access_token,
        calendar_event_id,
        title,
        start_dt,
        end_dt,
        attendee_email=None,
        description="",
        timezone_name="UTC",
    ):
        """
        Update an existing Google Calendar demo event (time, title, attendee).
        Preserves existing Meet link when present.
        """
        event_id = (calendar_event_id or "").strip()
        if not event_id:
            raise GoogleCalendarApiError("Missing Google Calendar event id")

        url = f"{CalendarService.GOOGLE_CALENDAR_API}/calendars/primary/events/{event_id}"
        headers = {
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
        }
        params = {"sendUpdates": "all"}

        start_iso, end_iso, tz_name = CalendarService._google_event_times(
            start_dt, end_dt, timezone_name
        )
        payload = {
            "summary": title,
            "description": description,
            "start": {"dateTime": start_iso, "timeZone": tz_name},
            "end": {"dateTime": end_iso, "timeZone": tz_name},
        }
        if attendee_email:
            payload["attendees"] = [{"email": attendee_email.strip()}]

        response = requests.patch(
            url, headers=headers, json=payload, params=params, timeout=30
        )
        CalendarService._raise_for_google_response(
            response, prefix="Failed to update Google Calendar demo event"
        )
        event = response.json()
        meet_link = CalendarService._extract_meet_link(event)
        return {
            "calendar_event_id": event.get("id", event_id),
            "meeting_link": meet_link,
            "html_link": event.get("htmlLink", ""),
        }
