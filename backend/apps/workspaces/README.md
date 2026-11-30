# Workspaces Application

## Purpose
Manages the multi-tenancy aspect of the application. A "Company" in the business logic maps to a "Workspace" here.

## Components
- **Models**:
    - `Workspace`: The tenant entity.
    - `WorkspaceMembership`: Link between User and Workspace with Roles.
- **API**:
    - Onboarding (Create Company).
    - Team Management (Invite, Remove members).
    - Role assignment.

## Dependencies
- Depends on: `users`.
- Used by: `events`, `forms`, `leads`.
