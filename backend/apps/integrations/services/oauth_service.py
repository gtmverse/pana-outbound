import os
import secrets
from django.conf import settings
from urllib.parse import urlencode


class OAuthService:
    """Service for handling OAuth authentication flows for calendar providers."""
    
    # OAuth endpoints
    GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
    MICROSOFT_AUTH_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize'
    
    # Google OAuth scopes for calendar
    GOOGLE_SCOPES = [
        'https://www.googleapis.com/auth/calendar',
        'https://www.googleapis.com/auth/calendar.readonly',
        'https://www.googleapis.com/auth/userinfo.email',
        'https://www.googleapis.com/auth/userinfo.profile',
    ]
    
    # Microsoft OAuth scopes for calendar
    MICROSOFT_SCOPES = [
        "offline_access",
        "User.Read",
        "Calendars.Read",
        "Calendars.ReadWrite",
    ]
    
    @staticmethod
    def generate_google_auth_url(redirect_uri, *, state=None, workspace_id=None):
        """
        Generate Google OAuth authorization URL.

        ``state`` must be a one-time OAuthState token (see OAuthState.create_state).
        ``workspace_id`` is deprecated and ignored when ``state`` is provided.
        """
        client_id = (getattr(settings, "GOOGLE_OAUTH_CLIENT_ID", None) or "").strip()
        if not client_id:
            raise ValueError(
                "Google OAuth client ID is not configured. Set GOOGLE_CLIENT_ID or "
                "GOOGLE_OAUTH_CLIENT_ID in the Django environment (backend .env)."
            )
        oauth_state = state or secrets.token_urlsafe(32)
        params = {
            'client_id': client_id,
            'redirect_uri': redirect_uri,
            'response_type': 'code',
            'scope': ' '.join(OAuthService.GOOGLE_SCOPES),
            'access_type': 'offline',
            'prompt': 'consent',
            'state': oauth_state,
        }
        
        return f"{OAuthService.GOOGLE_AUTH_URL}?{urlencode(params)}"
    
    @staticmethod
    def generate_microsoft_auth_url(redirect_uri, *, state=None, workspace_id=None):
        """
        Generate Microsoft OAuth authorization URL.

        ``state`` must be a one-time OAuthState token (see OAuthState.create_state).
        """
        oauth_state = state or secrets.token_urlsafe(32)
        params = {
            'client_id': settings.MICROSOFT_OAUTH_CLIENT_ID,
            'redirect_uri': redirect_uri,
            'response_type': 'code',
            'scope': ' '.join(OAuthService.MICROSOFT_SCOPES),
            'access_type': 'offline',
            'prompt': 'consent',
            'state': oauth_state,
        }
        
        return f"{OAuthService.MICROSOFT_AUTH_URL}?{urlencode(params)}"
    
    @staticmethod
    def validate_provider(provider):
        """
        Validate if provider is supported.
        
        Args:
            provider: Provider name ('google' or 'microsoft')
            
        Returns:
            Boolean indicating if provider is valid
        """
        return provider.lower() in ['google', 'microsoft', 'outlook']
    
    @staticmethod
    def normalize_provider(provider):
        """
        Normalize provider name.
        'outlook' -> 'microsoft'
        
        Args:
            provider: Provider name
            
        Returns:
            Normalized provider name
        """
        if provider.lower() == 'outlook':
            return 'microsoft'
        return provider.lower()
