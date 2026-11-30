# Google Calendar OAuth Integration

## Overview

This document describes the Google Calendar OAuth integration for the Event Management platform. When users complete the onboarding process, they can connect their Google Calendar to sync events.

## How It Works

### 1. Backend OAuth URL Generation

The backend generates a proper Google OAuth URL using the `OAuthService` class:

- Located in: `apps/integrations/services/oauth_service.py`
- Endpoint: `POST /api/v1/integrations/calendar/connect/`
- Input: `{ "provider": "google", "redirect_uri": "callback_url" }`
- Output: `{ "auth_url": "https://accounts.google.com/o/oauth2/...", "provider": "google" }`

### 2. User Authorization

Users are redirected to Google's OAuth consent screen where they grant permission to access their calendar.

### 3. OAuth Callback

After authorization, Google redirects to the callback URL with an authorization code.

### 4. Backend Calendar Connection

The frontend sends the authorization code to the backend callback endpoint:

- Endpoint: `POST /api/v1/integrations/calendar/callback/`
- Input: `{ "provider": "google", "code": "auth_code", "calendar_email": "user@gmail.com" }`
- Database: Stores the connection in `CalendarConnection` model

### 5. Connection Verification

Users can check their connection status:

- Endpoint: `GET /api/v1/integrations/calendar/status/`

## Database Model

Calendar connections are stored in the `CalendarConnection` model (`apps/onboarding/models/calendar_connection.py`):

- Stores provider (google/outlook)
- Stores authorization code/tokens
- Tracks connection status
- Maintains timestamps

## Setup Instructions

### 1. Google OAuth Credentials

Create Google OAuth 2.0 credentials:

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project
3. Enable the Google Calendar API
4. Create OAuth 2.0 Client ID (Web application)
5. Set authorized redirect URIs to: `http://localhost:3000/connect-calendar` (for development)

### 2. Environment Variables

Add these to your `.env` file:

```
GOOGLE_OAUTH_CLIENT_ID=your_client_id
GOOGLE_OAUTH_CLIENT_SECRET=your_client_secret
MICROSOFT_OAUTH_CLIENT_ID=your_microsoft_client_id
MICROSOFT_OAUTH_CLIENT_SECRET=your_microsoft_client_secret
FERNET_KEY=your_fernet_key_for_encryption
```

### 3. Google OAuth Scopes

The following scopes are requested:

- `https://www.googleapis.com/auth/calendar` - Read/write calendar events
- `https://www.googleapis.com/auth/calendar.readonly` - Read calendar events
- `https://www.googleapis.com/auth/userinfo.email` - Read email
- `https://www.googleapis.com/auth/userinfo.profile` - Read profile info

## API Endpoints

### 1. Generate OAuth URL

```
POST /api/v1/integrations/calendar/connect/
Authorization: Bearer {token}

Request:
{
  "provider": "google",
  "redirect_uri": "http://localhost:3000/connect-calendar"  // optional
}

Response:
{
  "auth_url": "https://accounts.google.com/o/oauth2/v2/auth?...",
  "provider": "google"
}
```

### 2. Handle OAuth Callback

```
POST /api/v1/integrations/calendar/callback/
Authorization: Bearer {token}

Request:
{
  "provider": "google",
  "code": "authorization_code_from_google",
  "calendar_email": "user@gmail.com"  // optional
}

Response:
{
  "message": "Google calendar connected successfully",
  "provider": "google",
  "calendar_email": "user@gmail.com",
  "is_connected": true
}
```

### 3. Get Connection Status

```
GET /api/v1/integrations/calendar/status/
Authorization: Bearer {token}

Response:
[
  {
    "provider": "google",
    "is_connected": true,
    "calendar_email": "user@gmail.com",
    "connected_at": "2025-12-12T10:30:00Z"
  }
]
```

## Frontend Integration

### CalendarIntegration Component

Location: `frontend/components/onboarding/CalendarIntegration.jsx`

- Displays Google and Microsoft calendar connection options
- Calls `/integrations/calendar/connect/` to get OAuth URL
- Redirects user to OAuth provider
- Handles OAuth callback

### Connect Calendar Page

Location: `frontend/pages/connect-calendar.js`

- Handles OAuth callbacks from Google/Microsoft
- Processes the authorization code
- Calls `/integrations/calendar/callback/` to save connection

## File Structure

```
backend/apps/integrations/
├── api/
│   └── calendar.py (OAuth endpoints)
├── services/
│   └── oauth_service.py (OAuth URL generation)
├── models/
│   └── oauth_token.py
└── urls.py

backend/apps/onboarding/
├── models/
│   └── calendar_connection.py (Connection storage)
└── services/
    └── onboarding_service.py

frontend/components/onboarding/
└── CalendarIntegration.jsx

frontend/pages/
└── connect-calendar.js
```

## Future Enhancements

1. **Token Exchange**: Currently stores authorization code; should exchange for actual tokens
2. **Token Refresh**: Implement token refresh mechanism
3. **Event Sync**: Implement actual calendar event syncing
4. **Error Handling**: Add more specific error messages
5. **Webhook Support**: Implement webhooks for real-time event updates

## Troubleshooting

### 404 Error on OAuth URL Endpoint

- Ensure `/api/v1/integrations/calendar/connect/` is correctly mapped in `urls.py`
- Check that the frontend is calling the correct API endpoint

### OAuth Callback Not Working

- Verify redirect URI matches in Google OAuth settings and backend
- Check that `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` are set
- Ensure frontend sends correct `provider` and `code` parameters

### Calendar Connection Not Saving

- Check that `CalendarConnection` model exists and migrations are applied
- Verify user is authenticated (check token)
- Review database logs for constraint violations

## Notes

- Currently stores authorization code in database; this should be replaced with actual token exchange in production
- Add proper error handling and logging for OAuth failures
- Implement rate limiting for OAuth endpoints
- Consider implementing token refresh mechanism
