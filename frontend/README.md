# Event Growth Platform - Next.js Frontend

Production-ready Next.js authentication UI with NextAuth v4 integration.

## Features

- ✅ **NextAuth v4** for session management
- ✅ **Email/Password** authentication
- ✅ **Google OAuth** (web)
- ✅ **Password Reset** flow with Loops email integration
- ✅ **Email Verification** via Loops
- ✅ **Workspace Invites** with token-based acceptance
- ✅ **Calendar OAuth** connection (Google & Microsoft)
- ✅ **Automatic Token Refresh** with transparent retry
- ✅ **Protected Routes** with server-side session validation
- ✅ **Responsive Design** with TailwindCSS

## Tech Stack

- **Next.js 14** (Latest LTS)
- **NextAuth v4** for authentication
- **React Query** (@tanstack/react-query) for data fetching
- **TailwindCSS** for styling
- **React Hot Toast** for notifications
- **Jest & React Testing Library** for testing

## Getting Started

### Prerequisites

- Node.js 18+
- npm or yarn
- Backend API running (see backend README)

### Installation

1. Install dependencies:

```bash
npm install
```

2. Copy environment variables:

```bash
cp .env.example .env
```

3. Configure environment variables (see [Environment Variables](#environment-variables))

4. Run development server:

```bash
npm run dev
```

5. Open [http://localhost:3000](http://localhost:3000)

## Environment Variables

### Required

- `NEXT_PUBLIC_API_URL` - Backend API URL (e.g., `http://localhost:8000/api`)
- `NEXTAUTH_URL` - Your app URL (e.g., `http://localhost:3000`)
- `NEXTAUTH_SECRET` - Secret for NextAuth JWT encryption (generate with `openssl rand -base64 32`)

### Optional

- `GOOGLE_CLIENT_ID` - Google OAuth client ID
- `GOOGLE_CLIENT_SECRET` - Google OAuth client secret
- `LOOPS_*` - Loops transactional email IDs (see [Loops Integration](#loops-integration))

## Pages

### `/login`

Email/password login with Google OAuth option.

### `/signup`

User registration with:

- First Name
- Last Name
- Company
- Email
- Password
- Confirm Password

On success, auto-logs in and redirects to `/dashboard`.

### `/forgot-password`

Request password reset. Sends email via Loops.

### `/reset-password?token=...`

Reset password with token from email.

### `/verify-email?token=...`

Email verification page (triggered from Loops email).

### `/dashboard`

Protected page showing user details:

- First Name, Last Name
- Email
- Company/Workspace
- Role

### `/invite/accept?token=...`

Accept workspace invitation. Redirects to login if not authenticated.

### `/connect-calendar`

Connect Google or Microsoft calendar via OAuth.

### `/otp`

OTP login flow (if backend supports).

## AI Notetaker

`/events/{workspaceId}/ai-notetaker` records a booth conversation from the browser microphone and
shows live text while people talk. After **Stop and summarise**, the backend writes the final transcript,
a summary and a short title (usually under a minute). No event is needed to start: link a lead
afterwards, and the note takes that lead's event and saves the summary to the lead's notes. Nothing
is sent to a CRM automatically. API: `docs/ai-notetaker.md`.

### Environment

```bash
NEXT_PUBLIC_AI_NOTETAKER=1                              # show the page + "AI Notetaker" in the team sidebar
NEXT_PUBLIC_VOICE_WS_URL=ws://localhost:8000/ws/voice/  # optional; default is derived from NEXT_PUBLIC_API_URL
```

`NEXT_PUBLIC_*` values are baked in at build time: restart `npm run dev` / rebuild after changing them.

### Run locally

1. Backend: `daphne -b 0.0.0.0 -p 8000 project.asgi:application` (`runserver` doesn't serve
   WebSockets). Live text and the summary need `SONIOX_API_KEY` and an LLM key in `backend/.env`.
2. Frontend: `npm run dev`, log in, pick a team workspace, open **AI Notetaker**.
3. **Start recording**, tick **The visitor agreed to be recorded**, allow the microphone, talk,
   **Stop and summarise**. Then **Link lead to this note**.

`http://localhost` is a secure origin; a phone needs HTTPS (e.g. `cloudflared tunnel` for both
servers, with `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_VOICE_WS_URL` on the API tunnel). The microphone is
allowed only on this page (`next.config.js`); every other page keeps `microphone=()`.

## API Integration

### Backend Endpoints

The frontend expects the following backend endpoints:

#### Signup

```bash
POST /api/auth/signup/
Content-Type: application/json

{
  "first_name": "John",
  "last_name": "Doe",
  "company": "Acme Corp",
  "email": "john@example.com",
  "password": "securepass123"
}

Response:
{
  "access": "eyJ0eXAiOiJKV1QiLCJhbGc...",
  "refresh": "eyJ0eXAiOiJKV1QiLCJhbGc...",
  "user": {
    "id": "uuid",
    "email": "john@example.com",
    "first_name": "John",
    "last_name": "Doe",
    "company": "Acme Corp"
  }
}
```

#### Login

```bash
POST /api/auth/login/
Content-Type: application/json

{
  "email": "john@example.com",
  "password": "securepass123"
}

Response:
{
  "access": "eyJ0eXAiOiJKV1QiLCJhbGc...",
  "refresh": "eyJ0eXAiOiJKV1QiLCJhbGc...",
  "user": { ... }
}
```

#### Token Refresh

```bash
POST /api/auth/token/refresh/
Content-Type: application/json

{
  "refresh": "eyJ0eXAiOiJKV1QiLCJhbGc..."
}

Response:
{
  "access": "eyJ0eXAiOiJKV1QiLCJhbGc...",
  "refresh": "eyJ0eXAiOiJKV1QiLCJhbGc..."
}
```

#### Password Reset Request

```bash
POST /api/auth/password-reset/request/
Content-Type: application/json

{
  "email": "john@example.com"
}

Response:
{
  "message": "Password reset link sent to your email"
}
```

#### Password Reset Confirm

```bash
POST /api/auth/password-reset/confirm/
Content-Type: application/json

{
  "token": "reset-token-from-email",
  "new_password": "newsecurepass123"
}

Response:
{
  "message": "Password reset successfully"
}
```

#### Get Current User

```bash
GET /api/auth/user
Authorization: Bearer <access_token>

Response:
{
  "user": {
    "id": "uuid",
    "email": "john@example.com",
    "first_name": "John",
    "last_name": "Doe",
    "company": "Acme Corp"
  },
  "active_workspace": {
    "id": "uuid",
    "name": "Acme Corp"
  },
  "roles": {
    "workspace-uuid": "admin"
  }
}
```

#### Logout

```bash
POST /api/auth/logout/
Authorization: Bearer <access_token>
Content-Type: application/json

{
  "refresh": "eyJ0eXAiOiJKV1QiLCJhbGc..."
}

Response:
{
  "message": "Logged out successfully"
}
```

## Loops Integration

### Overview

Loops is used for transactional emails. The backend handles all Loops API calls. The frontend triggers these flows by calling backend endpoints.

### Environment Variables

Add these to your backend `.env` (not frontend):

```bash
# Loops Transactional Email IDs
LOOPS_EMAIL_SIGNUP_TRANSCATIONAL_ID=your-signup-template-id
LOOPS_EMAIL_INVITE_TRANSCATIONAL_ID=your-invite-template-id
LOOPS_FORM_SUBMISSION_NOTIFICATION_TRNSACTIONAL_ID=your-form-template-id
LOOPS_EMAIL_RESET_PASSWORD_TRANSACTIONAL_ID=your-reset-password-template-id

# Loops Webhook URLs
USER_CREATED_WEBHOOK_URL=https://app.loops.so/api/v1/events/send
LOOPS_TRANSACTIONAL_WEBHOOK_URL=https://app.loops.so/api/v1/transactional

# Loops API Key
LOOPS_API_KEY=your-loops-api-key
```

### Email Flows

#### 1. Signup Email

**Trigger**: User completes signup form  
**Frontend Action**: `POST /api/auth/signup/`  
**Backend Action**: Calls Loops with `LOOPS_EMAIL_SIGNUP_TRANSCATIONAL_ID`

**Loops Webhook Payload** (example):

```json
{
  "transactionalId": "LOOPS_EMAIL_SIGNUP_TRANSCATIONAL_ID",
  "email": "user@example.com",
  "dataVariables": {
    "firstName": "John",
    "lastName": "Doe",
    "company": "Acme Corp",
    "verificationLink": "https://yourapp.com/verify-email?token=..."
  }
}
```

#### 2. Password Reset Email

**Trigger**: User requests password reset  
**Frontend Action**: `POST /api/auth/password-reset/request/`  
**Backend Action**: Calls Loops with `LOOPS_EMAIL_RESET_PASSWORD_TRANSACTIONAL_ID`

**Loops Webhook Payload**:

```json
{
  "transactionalId": "LOOPS_EMAIL_RESET_PASSWORD_TRANSACTIONAL_ID",
  "email": "user@example.com",
  "dataVariables": {
    "resetLink": "https://yourapp.com/reset-password?token=..."
  }
}
```

#### 3. Invite Email

**Trigger**: Admin creates workspace invite  
**Frontend Action**: `POST /api/auth/invite/`  
**Backend Action**: Calls Loops with `LOOPS_EMAIL_INVITE_TRANSCATIONAL_ID`

**Loops Webhook Payload**:

```json
{
  "transactionalId": "LOOPS_EMAIL_INVITE_TRANSCATIONAL_ID",
  "email": "invitee@example.com",
  "dataVariables": {
    "workspaceName": "Acme Corp",
    "inviterName": "John Doe",
    "inviteLink": "https://yourapp.com/invite/accept?token=..."
  }
}
```

### Loops Email Template Requirements

Your Loops email templates should include:

1. **Signup Email**:
   - Welcome message
   - Verification link: `{{verificationLink}}`
   - User name: `{{firstName}} {{lastName}}`

2. **Password Reset Email**:
   - Reset instructions
   - Reset link: `{{resetLink}}`
   - Expiration notice

3. **Invite Email**:
   - Invitation message
   - Workspace name: `{{workspaceName}}`
   - Inviter name: `{{inviterName}}`
   - Invite link: `{{inviteLink}}`

## Google OAuth Setup

### 1. Create Google OAuth Credentials

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select existing
3. Enable Google+ API
4. Go to "Credentials" → "Create Credentials" → "OAuth client ID"
5. Choose "Web application"
6. Add authorized redirect URIs:
   - `http://localhost:3000/api/auth/callback/google` (development)
   - `https://yourdomain.com/api/auth/callback/google` (production)

### 2. Configure Environment Variables

```bash
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
```

### 3. Backend Integration

The backend should handle Google OAuth token exchange. Add this endpoint:

```python
# backend/accounts/views.py
@api_view(['POST'])
@permission_classes([AllowAny])
def google_oauth_view(request):
    """Exchange Google OAuth token for JWT tokens."""
    access_token = request.data.get('access_token')
    id_token = request.data.get('id_token')

    # Verify token with Google
    # Create or get user
    # Return JWT tokens
    return Response({
        'access': access_token,
        'refresh': refresh_token,
        'user': user_data
    })
```

## Token Refresh Flow

The API client automatically handles token refresh:

1. **Request with access token** → 401 response
2. **Fetch refresh token** from NextAuth session
3. **Call refresh endpoint** → Get new access token
4. **Update NextAuth session** with new tokens
5. **Retry original request** with new access token
6. **If refresh fails** → Redirect to login

## Security Best Practices

### Production Checklist

- [ ] Set `NEXTAUTH_SECRET` to a strong random value
- [ ] Use HTTPS (`NEXTAUTH_URL` with `https://`)
- [ ] Set secure cookies (automatic in production)
- [ ] Configure CORS on backend
- [ ] Use environment variables for all secrets
- [ ] Enable CSP headers
- [ ] Disable debug mode (`NODE_ENV=production`)

### Cookie Configuration

NextAuth cookies are configured with:

- `httpOnly: true` - Prevents XSS attacks
- `secure: true` - HTTPS only in production
- `sameSite: 'lax'` - CSRF protection

### Backend Refresh Token Storage

**Recommended**: Backend sets refresh token as httpOnly cookie on login:

```python
# Django example
response = Response({'access': access_token, 'user': user_data})
response.set_cookie(
    'refresh_token',
    refresh_token,
    httponly=True,
    secure=True,
    samesite='Lax',
    max_age=7*24*60*60  # 7 days
)
```

If backend doesn't set cookies, NextAuth stores refresh token encrypted in JWT (less secure but functional).

## Testing

### Run Tests

```bash
npm test
```

### Test Coverage

- API client token refresh logic
- Login page form submission
- Signup page validation and flow
- Protected route access

### Example Test

```javascript
// pages/__tests__/login.test.js
import { render, screen, fireEvent } from "@testing-library/react";
import Login from "../login";

test("submits login form", async () => {
  render(<Login />);
  fireEvent.change(screen.getByPlaceholderText("Email address"), {
    target: { value: "test@example.com" },
  });
  fireEvent.click(screen.getByText("Sign in"));
  // Assertions...
});
```

## Deployment

### Build for Production

```bash
npm run build
npm start
```

### Environment Variables

Set all environment variables in your hosting platform:

- Vercel: Project Settings → Environment Variables
- Netlify: Site Settings → Environment Variables
- Docker: `.env` file or environment variables

### Next Steps for SSO

To add SSO later:

1. Add SSO provider to NextAuth config:

```javascript
// pages/api/auth/[...nextauth].js
import SAMLProvider from "next-auth/providers/saml";

providers: [
  // ... existing providers
  SAMLProvider({
    id: "saml",
    name: "SAML SSO",
    // ... config
  }),
];
```

2. Add SSO login button to login page
3. Configure backend to handle SSO assertions
4. Update user model if needed for SSO attributes

## Troubleshooting

### "Invalid credentials" on login

- Check backend API is running
- Verify `NEXT_PUBLIC_API_URL` is correct
- Check backend logs for errors

### Token refresh fails

- Verify refresh token is valid
- Check backend refresh endpoint
- Ensure `NEXTAUTH_SECRET` is set

### Google OAuth not working

- Verify redirect URI matches Google Console
- Check `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`
- Ensure backend Google OAuth endpoint exists

### Loops emails not sending

- Verify backend has Loops API key
- Check transactional IDs are correct
- Review backend logs for Loops API errors

## Mobile Integration Notes

For mobile apps (React Native, etc.):

See **[docs/MOBILE_GOOGLE_AUTH.md](../docs/MOBILE_GOOGLE_AUTH.md)** for Google Sign-In (`idToken` → `POST /api/v1/users/auth/google/mobile/`).

1. **Don't use NextAuth** - Use direct API calls
2. **Store refresh token securely**:
   - iOS: Keychain
   - Android: Keystore
3. **Handle token refresh** in API client
4. **Use same backend endpoints** as web
5. **Store access token in memory** (ephemeral)

Example mobile API client:

```javascript
// Mobile API client
class MobileApiClient {
  async getAccessToken() {
    // Get from secure storage
    return await SecureStore.getItemAsync("access_token");
  }

  async refreshToken() {
    const refreshToken = await SecureStore.getItemAsync("refresh_token");
    const response = await fetch(`${API_URL}/auth/token/refresh/`, {
      method: "POST",
      body: JSON.stringify({ refresh: refreshToken }),
    });
    const { access, refresh } = await response.json();
    await SecureStore.setItemAsync("access_token", access);
    await SecureStore.setItemAsync("refresh_token", refresh);
    return access;
  }
}
```

## Support

- **Backend API Docs**: See `backend/accounts/INTEGRATION.md`
- **NextAuth Docs**: https://next-auth.js.org/
- **React Query Docs**: https://tanstack.com/query/latest
