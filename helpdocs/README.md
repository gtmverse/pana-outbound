# Pana — API docs site

Documentation site for the Event Growth Platform.

| Section | Folder |
| ------- | ------ |
| Guides — Integrations | `docs/guides/integrations/` |
| API | `docs/api/` |

## Contents

- **Integrations** — connect Calendly, Google Calendar, HubSpot, Pipedrive, Salesforce, Knowlarity, Slack
- Overview, authentication (JWT + PAT), conventions
- Workspaces, billing, onboarding
- **Developers** — access tokens & webhooks
- Events, tasks, leads, demo bookings
- Forms, expenses, notifications
- Integrations, dashboard, public API
- **Interactive API explorer** — embedded Swagger UI

```bash
cd helpdocs
npm install
npm run start
```

Home redirects to `/events/api/intro`.

Swagger (live): `https://eventsapi.pana.space/api/docs/`

Refresh the local OpenAPI schema file:

```bash
npm run fetch-schema
```

Build: `npm run build`
