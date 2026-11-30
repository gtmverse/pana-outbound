---
sidebar_position: 1
title: API overview
---

# API overview

The Event Growth Platform exposes a **REST JSON API** for events, leads, forms, expenses, integrations, and developer tools (access tokens & webhooks).

## Base URL

All API requests use:

```
https://events.pana.space/api
```

| | URL |
| --- | --- |
| **REST API** | `https://events.pana.space/api` |
| **Swagger UI** | `https://eventsapi.pana.space/api/docs/` |
| **OpenAPI schema** | `https://eventsapi.pana.space/api/schema/` |
| **WebSocket** | `wss://events.pana.space/ws/notifications/` |

Example full URL:

```
https://events.pana.space/api/v1/{workspace_id}/events/
```

## URL patterns

Most product APIs are **workspace-scoped**:

```
/api/v1/{workspace_id}/events/
/api/v1/{workspace_id}/leads/
/api/v1/{workspace_id}/forms/
```

Global routes (no workspace in path):

```
/api/v1/users/…
/api/v1/workspaces/…
/api/v1/integrations/…
/api/v1/onboarding/…
/api/v1/demo-bookings/…
/api/v1/billing/…
/api/v1/devices/…
```

Public routes (no auth):

```
/api/public/events/…
/api/public/forms/…
/api/public/business-cards/…
/api/public/workspaces/…
```

## Authentication

| Method | Header | Use case |
| ------ | ------ | -------- |
| JWT | `Authorization: Bearer <access_token>` | Web app, mobile, user sessions |
| PAT | `Authorization: Bearer pat_…` | Server-to-server, scripts, integrations |

See [Authentication](./authentication.md).

## Content type

Send JSON bodies with:

```http
Content-Type: application/json
```

## Interactive explorer

OpenAPI Swagger UI:

```
https://eventsapi.pana.space/api/docs/
```

Or use the embedded [Interactive API explorer](./openapi-explorer.md) in this docs site.

OpenAPI schema:

```
https://eventsapi.pana.space/api/schema/
```

## Postman

Example collection: `postman/` at the repo root.

## API sections

| Section | Description |
| ------- | ----------- |
| [Interactive API explorer](./openapi-explorer.md) | Swagger UI with full request/response JSON |
| [Authentication](./authentication.md) | Sign up, login, JWT, PAT |
| [Conventions](./conventions.md) | Errors, permissions, pagination |
| [Workspaces](./workspaces.md) | Members, settings, public hosts |
| [Billing & onboarding](./billing-onboarding.md) | Subscriptions, onboarding flow |
| [Developers](./developers/access-tokens.md) | Access tokens & webhooks |
| [Events](./events.md) | Event CRUD, discovery, landing pages, assets |
| [Tasks](./tasks.md) | Task groups & tasks on events/leads |
| [Leads](./leads.md) | Lead capture, OCR, import/export |
| [Demo bookings](./demo-bookings.md) | Demo scheduling |
| [Forms](./forms.md) | Lead capture forms |
| [Expenses](./expenses.md) | Expenses, budgets, ROI |
| [Notifications](./notifications.md) | In-app notifications |
| [Integrations](../guides/integrations/overview.md) | HubSpot, Calendly, calendar, CRM (product guides) |
| [Integrations API](./integrations.md) | HubSpot, Calendly, calendar, CRM (REST) |
| [Dashboard & insights](./dashboard.md) | KPIs, reports, exports |
| [Content settings](./content.md) | Tags, categories, roles, templates |
| [Attachments](./attachments.md) | File uploads |
| [Pre-event signals](./signals.md) | AI social signals |
| [Public API](./public-api.md) | Unauthenticated public endpoints |
