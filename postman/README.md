# Postman Collection for Event Management API

This directory contains Postman collections and environments for testing the Event Management API.

## Regenerate collection

When backend routes change, regenerate from OpenAPI:

```bash
python postman/generate_collection.py
```

Source: `helpdocs/static/openapi-schema.yaml` (538+ requests, grouped by module).

## Files

- `collections/Event_Management_API.postman_collection.json` - Complete API collection (auto-generated)
- `environments/local.postman_environment.json` - Local development environment variables

## Setup

1. **Import Collection**: Import `collections/event-management-api.postman_collection.json` into Postman
2. **Import Environment**: Import `environments/production.postman_environment.json` (or `local.postman_environment.json` for local dev)
3. **Select Environment**: Select **Production (events.pana.space)** in Postman
4. **Update Variables**: Production `base_url` is `https://events.pana.space`

## Collection Structure

### Authentication
- Signup
- Login
- Logout
- Request OTP
- Verify OTP
- Get Current User

### Onboarding
- Get Onboarding Data
- Save All Onboarding Data
- Update Company
- Update Profile
- Connect Calendar
- Send Team Invitations
- Accept Team Invitation
- Complete Onboarding

### Events
- List Events (with filtering)
- Create Event
- Get Event
- Update Event
- Delete Event (Soft)
- Delete Event (Hard)
- Publish Event
- Unpublish Event

### Integrations
- Connect Calendar
- Calendar Callback
- Get Calendar Status

### Workspaces
- Create Company/Workspace
- Invite Member

## Usage

1. **Login First**: Use the "Login" endpoint to get your `access_token` and `refresh_token`
2. **Set Tokens**: The tokens will be automatically saved to environment variables (you may need to set up a test script)
3. **Use Authenticated Endpoints**: All other endpoints will use the `access_token` from the environment

## Environment Variables

- `base_url`: API host (production: `https://events.pana.space`; local: `http://localhost:8000`)
- `access_token`: JWT access token (set after login)
- `refresh_token`: JWT refresh token (set after login)
- `workspace_id`: Workspace UUID (set after creating/selecting workspace)
- `user_id`: User UUID (set after login)
- `event_id`: Event UUID (set after creating event)
- `vendor_id`: Vendor UUID (if needed)

## Notes

- All authenticated endpoints require the `Authorization: Bearer {{access_token}}` header
- Replace placeholder values in request bodies with actual data
- UUIDs should be in standard UUID format
- Date/time fields should be in ISO 8601 format (e.g., "2024-06-15T09:00:00Z")

