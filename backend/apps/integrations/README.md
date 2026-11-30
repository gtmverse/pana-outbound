# Integrations platform

Unified connector architecture for third-party CRM, calendar, telephony, and scheduling integrations.

**Full guide (backend + frontend):** [docs/ADDING_AN_INTEGRATION.md](../../../docs/ADDING_AN_INTEGRATION.md)

## Architecture

```
providers/{key}/
  manifest.json     # Catalog metadata (auto-discovered)
  provider.py       # Connector class (connect, webhooks, disconnect)
  tests/

models/
  Connection              # integration_connections — canonical connection row
  IntegrationWebhookEvent # webhook idempotency ledger

services/
  connector_runtime.py    # Routes connect / webhook / disconnect to connectors
  credential_resolver.py    # Connection adapters for services
  sync_engine.py            # Unified POST .../connections/{id}/sync/
  connection_service.py     # upsert_connection helpers
  webhook_idempotency.py    # claim / release dedupe keys
```

All credentials live on `Connection`. Legacy per-provider token tables were removed (Phase 12).

## Platform API

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/v1/{workspace_id}/integrations/catalog/` | Provider catalog + connected flags |
| GET | `/api/v1/{workspace_id}/integrations/connections/` | Connection list (no credentials) |
| GET | `/api/v1/integrations/connections/{id}/` | Connection detail + provider metadata |
| POST | `/api/v1/integrations/connections/{id}/actions/{action}/` | Provider actions (register-webhook, etc.) |
| POST | `/api/v1/{workspace_id}/integrations/{key}/connect/` | Start OAuth or API-key connect |
| POST | `/api/v1/{workspace_id}/integrations/{key}/callback/` | OAuth code exchange |
| DELETE | `/api/v1/integrations/connections/{id}/` | Disconnect |
| POST | `/api/v1/integrations/connections/{id}/sync/` | Trigger sync (`background=true` for Celery) |
| POST | `/api/v1/integrations/webhooks/{key}/{workspace_id}/` | Scoped inbound webhook |
| POST | `/api/v1/integrations/webhooks/{key}/` | Global webhook (e.g. Calendly) |

Legacy routes under `/api/v1/integrations/hubspot/` etc. remain as thin aliases.

## Quick start

```bash
cd backend
python manage.py scaffold_connector my-crm \
  --name="My CRM" \
  --auth-type=oauth2 \
  --category=crm \
  --capability=sync_contacts \
  --register
```

Then follow [docs/ADDING_AN_INTEGRATION.md](../../../docs/ADDING_AN_INTEGRATION.md) for connector implementation, frontend, and tests.

## Settings

| Variable | Description |
|----------|-------------|
| `ENABLED_INTEGRATIONS` | Comma-separated provider keys; empty = all enabled |
| `INTEGRATIONS_ASYNC_WEBHOOKS` | Queue inbound webhooks to Celery (default `False`) |

Per-provider OAuth credentials: see `backend/.env.example`.

## Connector contract

All connectors extend `BaseConnector` (or `OAuth2Connector` / `ApiKeyConnector` mixins):

| Method | Required | Notes |
|--------|----------|-------|
| `start_connect` / `complete_connect` | OAuth | Used by platform connect/callback |
| `connect` | API key | Returns `connection_id`, optional `webhook_url` |
| `disconnect` | Optional | Revoke remote tokens |
| `verify_webhook` | If webhooks | Called before idempotency claim |
| `handle_webhook` | If webhooks | Process payload; return `{status: ok}` or DRF Response |

### CRM contact sync (unified engine)

Providers with `sync_contacts` capability register a `CrmSyncAdapter` in
`services/crm_sync/registry.py`. The platform handles pagination, upsert,
`SyncRun` jobs, and background Celery execution.

To add a new CRM:

1. Implement `CrmSyncAdapter` (`fetch_contacts_page`, `normalize_contact`)
2. Register in `services/crm_sync/registry.py`
3. Add manifest capability `sync_contacts`

Register the class in `providers/loader.py` → `CONNECTOR_CLASS_PATHS`.
