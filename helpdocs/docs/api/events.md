---
sidebar_position: 7
title: Events
---

# Events

Base path:

```
/api/v1/{workspace_id}/events/
```

## List & create

```http
GET  /api/v1/{workspace_id}/events/
POST /api/v1/{workspace_id}/events/
Authorization: Bearer <token>
Content-Type: application/json
```

### Create event — request body

```json
{
  "name": "SaaStr Annual 2026",
  "description": "Booth #42 — enterprise demos",
  "start_date": "2026-09-15",
  "end_date": "2026-09-17",
  "start_time": "09:00:00",
  "end_time": "18:00:00",
  "timezone": "America/Los_Angeles",
  "venue_name": "Moscone Center",
  "city": "San Francisco",
  "state": "CA",
  "country": "US",
  "allocated_budget": 25000,
  "expected_leads": 120,
  "expected_demo_bookings": 30
}
```

### Create event — response (`201 Created`)

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "name": "SaaStr Annual 2026",
  "status": "active",
  "start_date": "2026-09-15",
  "end_date": "2026-09-17",
  "allocated_budget": "25000.00",
  "effective_allocated_budget": 25000,
  "budget_base_currency": "USD",
  "actual_expenses": 0,
  "actual_leads": 0,
  "actual_demo_bookings": 0,
  "created_at": "2026-06-20T10:00:00Z"
}
```

### List events — response (`200 OK`)

```json
{
  "count": 1,
  "next": null,
  "previous": null,
  "results": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "name": "SaaStr Annual 2026",
      "status": "active",
      "start_date": "2026-09-15",
      "end_date": "2026-09-17",
      "actual_leads": 42,
      "actual_demo_bookings": 8
    }
  ]
}
```

Supports filtering via query params (status, date range, search — see [Interactive API explorer](./openapi-explorer.md)).

## Event detail

```http
GET    /api/v1/{workspace_id}/events/{event_id}/
PUT    /api/v1/{workspace_id}/events/{event_id}/
PATCH  /api/v1/{workspace_id}/events/{event_id}/
DELETE /api/v1/{workspace_id}/events/{event_id}/
```

### Update event — request body (PATCH)

```json
{
  "name": "SaaStr Annual 2026 (updated)",
  "allocated_budget": 30000,
  "expected_leads": 150
}
```

## Lifecycle

```http
POST /api/v1/{workspace_id}/events/{event_id}/complete/
POST /api/v1/{workspace_id}/events/{event_id}/reopen/
```

## Calendar sync

```http
POST /api/v1/{workspace_id}/events/sync-all/
```

Syncs events with connected Google Calendar. Virtual, hybrid, and webinar events also get a **Google Meet** link on the calendar entry; the URL is stored on the event as `custom_fields_data.google_calendar_meet_link`. See [Google Calendar integration](../guides/integrations/google-calendar.md).

## AI discovery

```http
GET  /api/v1/{workspace_id}/events/ai-suggested/
POST /api/v1/{workspace_id}/events/discovered/refresh/
GET  /api/v1/{workspace_id}/events/discovered/{discovered_id}/
GET  /api/v1/{workspace_id}/events/discovered/{discovered_id}/prefill/
POST /api/v1/{workspace_id}/events/discovered/{discovered_id}/save/
POST /api/v1/{workspace_id}/events/from-discovered/{discovered_id}/
```

## Landing pages

Workspace-level landing page library and event-scoped editors. Public pages are served via the **share** app (`/lp/`, `/e/`) and custom domains — see [Workspaces — Public hosts](./workspaces.md).

### Workspace landing pages (CRUD)

```http
GET    /api/v1/{workspace_id}/landing-pages/
POST   /api/v1/{workspace_id}/landing-pages/
GET    /api/v1/{workspace_id}/landing-pages/{page_id}/
PUT    /api/v1/{workspace_id}/landing-pages/{page_id}/
PATCH  /api/v1/{workspace_id}/landing-pages/{page_id}/
DELETE /api/v1/{workspace_id}/landing-pages/{page_id}/
Authorization: Bearer <token>
```

### Landing page AI (workspace)

```http
GET  /api/v1/{workspace_id}/landing-pages/ai-status/
POST /api/v1/{workspace_id}/landing-pages/generate-from-prompt/
POST /api/v1/{workspace_id}/landing-pages/{page_id}/refine-from-prompt/
GET  /api/v1/{workspace_id}/landing-pages/{page_id}/ai-chat/
```

### Event-scoped landing

```http
POST /api/v1/{workspace_id}/events/{event_id}/landing/apply-template/
POST /api/v1/{workspace_id}/events/{event_id}/landing/refine-from-prompt/
GET  /api/v1/{workspace_id}/events/{event_id}/landing/ai-chat/
```

## Activity & performance

```http
GET /api/v1/{workspace_id}/events/{event_id}/activity-log/
GET /api/v1/{workspace_id}/events/{event_id}/top-performers/
```

## Asset groups

```http
GET    /api/v1/{workspace_id}/events/{event_id}/asset-groups/
POST   /api/v1/{workspace_id}/events/{event_id}/asset-groups/
GET    /api/v1/{workspace_id}/events/{event_id}/asset-groups/{group_id}/
DELETE /api/v1/{workspace_id}/events/{event_id}/asset-groups/{group_id}/
```

## Pre-event signals (event-scoped)

See [Pre-event signals](./signals.md) for signal routes under `/events/{event_id}/signals/`.

## Tasks (event-scoped)

See [Tasks](./tasks.md) for routes under `/events/{event_id}/tasks/`.

## Public event page

```http
GET /api/public/events/{event_id}/
```

No auth required. See [Public API](./public-api.md).
