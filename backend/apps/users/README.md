# Users Application

## Purpose
Handles all user identity, authentication, and security logging for the system.

## Components
- **Models**:
    - `User`: Extended Custom User model.
    - `OTP`: For handling email verification codes.
    - `AuthAudit`: Security log for all auth events.
- **API**:
    - Signin/Signup flows (OTP, Password, Google/Microsoft SSO).
    - Profile management.
- **Services**:
    - `otp_service`: Code generation and validation logic.
    - `sso_service`: Integrations with OAuth providers.

## Dependencies
- Used by: `workspaces`, `events`, `leads`.
