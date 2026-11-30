# Domain Applications

This directory contains the core domain modules of the Event Management System.

## Modules

### 1. Users (`apps/users`)
**Purpose**: Handles User Authentication, Identity, and Profile management.
**Key Features**:
- Signup/Login (OTP, Magic Link, Password).
- SSO (Google, Microsoft).
- User Profile management.
- Audit Logging.

### 2. Workspaces (`apps/workspaces`)
**Purpose**: Manages multi-tenancy and team collaboration.
**Key Features**:
- Workspace creation (Company onboarding).
- Team Membership & Roles.
- Member Invites.

### 3. Events (`apps/events`)
**Purpose**: The core event management engine.
**Key Features**:
- Event CRUD & Lifecycle.
- Task Management.
- Vendor Management.
- Budgeting & KPIs.

### 4. Leads (`apps/leads`)
**Purpose**: Lead Capture and Intelligence system.
**Key Features**:
- Lead Capture (QR, Manual, API).
- OCR Processing (Badge scanning).
- Person Identity Resolution (Deduplication).
- Demo Booking.

### 5. Integrations (`apps/integrations`)
**Purpose**: Shared external integration logic.
**Key Features**:
- Calendar Sync (Google, Outlook).
- CRM Integrations.

### 6. AI (`apps/ai`) — planned
**Purpose**: Workflow-native AI and specialized agents (Discovery, Insights, Event planner, Lead ops).
**Status**: Not implemented yet. See [docs/AI_AGENTS.md](../../docs/AI_AGENTS.md). **Four separate agent panels** (Discovery, Insights, Event planner, Lead ops) on domain pages — no global Copilot.

**AI capabilities live in other apps today:**
- Event discovery: `apps/events/services/event_discovery.py`
- CSV mapping: `apps/leads/services/csv_field_mapper.py`
- Speaker extraction: `apps/pre_event_signals/services/speaker_discovery.py`
