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
    def resolve_event_time_range_for_google(event):
        """
        Build (start_iso, end_iso, tz_name) for Google Calendar dateTime + timeZone.
        Prefers date fields, then start_datetime/end_datetime.
        """
        tz_name = (event.timezone or "UTC").strip() or "UTC"

        if event.start_date and event.end_date:
            s_time = (
                event.start_time.strftime("%H:%M:%S") if event.start_time else "00:00:00"
            )
            e_time = (
                event.end_time.strftime("%H:%M:%S") if event.end_time else "00:00:00"
            )
            start_iso = f"{event.start_date.isoformat()}T{s_time}"
            end_iso = f"{event.end_date.isoformat()}T{e_time}"
            return start_iso, end_iso, tz_name

        if event.start_date and not event.end_date:
            s_time = (
                event.start_time.strftime("%H:%M:%S") if event.start_time else "00:00:00"
            )
            e_time = (
                event.end_time.strftime("%H:%M:%S") if event.end_time else "23:59:59"
            )
            d = event.start_date.isoformat()
            return f"{d}T{s_time}", f"{d}T{e_time}", tz_name

        if event.start_datetime and event.end_datetime:
            return (
                CalendarService._dt_to_google_datetime(event.start_datetime),
                CalendarService._dt_to_google_datetime(event.end_datetime),
                tz_name,
            )

        if event.start_datetime:
            end_dt = event.end_datetime or (
                event.start_datetime + timedelta(hours=1)
            )
            return (
                CalendarService._dt_to_google_datetime(event.start_datetime),
                CalendarService._dt_to_google_datetime(end_dt),
                tz_name,
            )

        return None, None, None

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
    def event_should_include_google_meet(event) -> bool:
        """
        True when a synced Pana event should get a Google Meet link on Calendar.
        Virtual, hybrid, and webinar formats; optional custom_fields override.
        """
        custom = getattr(event, "custom_fields_data", None) or {}
        if custom.get("google_meet_on_calendar_sync") is True:
            return True
        if custom.get("google_meet_on_calendar_sync") is False:
            return False

        event_type = getattr(event, "event_type", None)
        metadata = getattr(event_type, "metadata", None) if event_type else None
        format_key = ""
        if isinstance(metadata, dict):
            format_key = str(metadata.get("format_key") or "").strip().lower()

        if format_key in ("virtual", "hybrid", "webinar"):
            return True

        has_venue = any(
            str(getattr(event, field, "") or "").strip()
            for field in ("venue_name", "address", "city")
        )
        if format_key == "in_person" or has_venue:
            return False

        return format_key in ("meetup", "") and not has_venue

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

    @staticmethod
    def sync_event_to_google_calendar(event, user, workspace):
        """
        High-level method to sync an Event model instance to Google Calendar.
        Handles both creation and updates.
        """
        import logging
        logger = logging.getLogger(__name__)
        
        print(f"\n[IMPORTANT] Starting Google Calendar sync for Event: {event.name} ({event.id})")
        logger.info(f"Starting Google Calendar sync for Event: {event.id}")
        
        try:
            # 1. Check if sync is enabled
            if not getattr(event, 'calendar_sync_enabled', True):
                print(f"[DEBUG] Sync skipped: calendar_sync_enabled is False for event {event.id}")
                return None

            oauth_token = CalendarService.get_workspace_google_token(workspace, user)

            if not oauth_token:
                msg = f"Sync aborted: No Google OAuth token found for ANY user in workspace {workspace.id}"
                print(f"[ERROR] {msg}")
                logger.warning(msg)
                event.calendar_sync_errors = {
                    'google': 'No connected Google account found for this workspace. Please connect one in Integrations.',
                    'timestamp': timezone.now().isoformat()
                }
                event.save(update_fields=['calendar_sync_errors'])
                return None
            
            print(f"[DEBUG] Using Google account: {oauth_token.user.email}")
            
            # 3. Ensure token is valid (refresh if needed)
            access_token = CalendarService.ensure_valid_token(oauth_token)
            print(f"[DEBUG] Token validated (starts with: {access_token[:10]}...)")
            
            # 4. Prepare event data for Google API (supports nullable dates / datetimes)
            start_iso, end_iso, tz_name = CalendarService.resolve_event_time_range_for_google(
                event
            )
            if not start_iso or not end_iso:
                msg = (
                    "Event has no start/end schedule; add dates before syncing to Google Calendar."
                )
                print(f"[DEBUG] Sync skipped: {msg}")
                logger.warning("Google Calendar sync skipped for event %s: %s", event.id, msg)
                event.calendar_sync_errors = {
                    "google": msg,
                    "timestamp": timezone.now().isoformat(),
                }
                event.save(update_fields=["calendar_sync_errors"])
                return None

            # Combine organizers and invited users for attendees
            all_emails = set()
            if isinstance(event.organizer, list):
                all_emails.update([e for e in event.organizer if isinstance(e, str) and '@' in e])
            if isinstance(event.invited_users, list):
                all_emails.update([e for e in event.invited_users if isinstance(e, str) and '@' in e])
            
            event_data = {
                'name': event.name,
                'description': event.description,
                'start_date': start_iso,
                'end_date': end_iso,
                'venue_name': event.venue_name,
                'address': event.address,
                'city': event.city,
                'country': event.country,
                'invited_users': list(all_emails),
                'timezone': tz_name,
                'online_meeting_enabled': getattr(event, 'online_meeting_enabled', False),
            }
            
            print(f"[DEBUG] Syncing to Google with Payload: {event_data}")

            include_google_meet = CalendarService.event_should_include_google_meet(event)
            if include_google_meet:
                print(f"[DEBUG] Including Google Meet for event {event.id}")
            
            # 5. API Call (Update or Create) with 401 retry logic
            def perform_sync(token):
                if event.google_calendar_event_id:
                    print(f"[DEBUG] Updating existing Google Calendar event: {event.google_calendar_event_id}")
                    return CalendarService.update_calendar_event(
                        token, 
                        event.google_calendar_event_id, 
                        event_data,
                        include_google_meet=include_google_meet,
                    )
                else:
                    print(f"[DEBUG] Creating new Google Calendar event...")
                    return CalendarService.create_calendar_event(
                        token, event_data, include_google_meet=include_google_meet
                    )

            try:
                result = perform_sync(access_token)
            except Exception as e:
                resp = getattr(e, "response", None)
                status_code = getattr(resp, "status_code", None)
                text401 = "401" in str(e) or status_code == 401
                if text401:
                    print("[DEBUG] 401 from Google Calendar API; refreshing token and retrying once...")
                    access_token = CalendarService.ensure_valid_token(
                        oauth_token, force_refresh=True
                    )
                    result = perform_sync(access_token)
                else:
                    raise e

            if not event.google_calendar_event_id:
                event.google_calendar_event_id = result.get('id')
                print(f"[DEBUG] Successfully created event ID: {event.google_calendar_event_id}")

            meet_link = result.get('meeting_link') or CalendarService._extract_meet_link(result)
            save_fields = ['google_calendar_event_id', 'calendar_sync_errors']
            if meet_link:
                custom = dict(event.custom_fields_data or {})
                custom['google_calendar_meet_link'] = meet_link
                event.custom_fields_data = custom
                save_fields.append('custom_fields_data')
            
            event.calendar_join_url = CalendarService._extract_meet_link(result) or event.calendar_join_url
            event.calendar_web_link = result.get('htmlLink') or event.calendar_web_link
            event.calendar_provider = 'google'
            event.calendar_sync_status = 'success'
            event.calendar_last_synced_at = timezone.now()

            # 6. Success Cleanup
            event.calendar_sync_errors = {}
            save_fields.extend([
                'calendar_join_url',
                'calendar_web_link',
                'calendar_provider',
                'calendar_sync_status',
                'calendar_last_synced_at',
            ])
            event.save(update_fields=save_fields)
            print(f"[IMPORTANT] Sync completed successfully for event {event.id}\n")
            return result
            
        except Exception as e:
            error_msg = str(e)
            print(f"[ERROR] Google Calendar sync FAILED: {error_msg}")
            logger.error(f"Google Calendar sync failed for event {event.id}: {error_msg}", exc_info=True)
            
            event.calendar_sync_status = 'failed'
            event.calendar_sync_errors = {
                'google': error_msg,
                'timestamp': timezone.now().isoformat()
            }
            event.save(update_fields=['calendar_sync_errors', 'calendar_sync_status'])
            raise e
