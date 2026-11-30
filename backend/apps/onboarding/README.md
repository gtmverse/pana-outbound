# Onboarding App

This app handles the onboarding workflow for new users:

## Features

1. **Company Creation** - First-time signup users create a company
2. **Personal Profile** - Users complete their personal information
3. **Calendar Connection** - Users connect Google or Outlook calendar
4. **Team Invitations** - Users invite team members to the company

## Models

- `Company` - Company information for workspace
- `PersonalProfile` - User's personal details within company
- `CalendarConnection` - OAuth tokens for calendar integration
- `TeamInvitation` - Invitations sent to team members

## API Endpoints

### Company
- `POST /api/onboarding/company/` - Create company
- `GET/PUT /api/onboarding/company/detail/` - Get/update company

### Profile
- `POST/PUT /api/onboarding/profile/` - Create/update profile
- `GET /api/onboarding/profile/detail/` - Get profile

### Calendar
- `POST /api/onboarding/calendar/` - Connect calendar
- `GET/DELETE /api/onboarding/calendar/detail/` - Get/disconnect calendar

### Invitations
- `POST /api/onboarding/invitations/` - Send invitations
- `GET /api/onboarding/invitations/list/` - List invitations
- `POST /api/onboarding/invitations/accept/` - Accept invitation

### Status
- `GET /api/onboarding/status/` - Get onboarding progress
- `POST /api/onboarding/complete/` - Mark onboarding as completed

## Usage

1. User signs up → Create company
2. Create personal profile
3. Connect calendar
4. Send team invitations
5. Complete onboarding
