# Railway Environment Variables Setup

## Your Upstash Redis URL

✅ **Your Redis URL is correct:**
```
REDIS_URL="rediss://default:[YOUR_UPSTASH_TOKEN]@[YOUR_UPSTASH_HOST]:6379"
```

**Note**: `rediss://` (with double 's') means TLS/SSL is enabled - this is correct for Upstash!

## Step-by-Step: Add to Railway

### 1. Go to Railway Dashboard
- Login to [railway.app](https://railway.app)
- Open your project
- Click on your **backend service** (Django app)

### 2. Add Environment Variable
- Click on **"Variables"** tab (top menu)
- Click **"+ New Variable"** button
- Fill in:
  - **Name**: `REDIS_URL`
  - **Value**: `rediss://default:[YOUR_UPSTASH_TOKEN]@[YOUR_UPSTASH_HOST]:6379`
- Click **"Add"**

### 3. Verify
- You should see `REDIS_URL` in your variables list
- Value should match exactly (including quotes if Railway adds them)

## Complete Environment Variables Checklist

Make sure you have all these in Railway:

### Required Variables

```bash
# Django Core
DJANGO_SETTINGS_MODULE=project.settings.production
DJANGO_SECRET_KEY=<your-secret-key>
DEBUG=False
ALLOWED_HOSTS=*.railway.app,yourdomain.com

# Database (from Supabase)
DATABASE_URL=postgresql://postgres.[ref]:[pass]@[host]:6543/postgres

# Redis (from Upstash) ✅ YOU HAVE THIS
REDIS_URL=rediss://default:[YOUR_UPSTASH_TOKEN]@[YOUR_UPSTASH_HOST]:6379

# CORS (the Pana Outbound frontend origins)
CORS_ALLOWED_ORIGINS=https://pana.space,https://www.pana.space

# App origin (emails, merge tags, Stripe returns).
APP_DOMAIN=<your-app-origin>

# Apify (pre-event signal scraping) — https://console.apify.com/account/integrations
APIFY_API_TOKEN=<your-apify-token>

# GeoIP (lead visitor location on public capture)
GEOIP_DB_PATH=/path/to/GeoLite2-City.mmdb
IPWARE_TRUSTED_PROXY_COUNT=1
```

### Celery worker (required for background scrapes)

The web service only runs Gunicorn. **Run scrape** queues a Celery task — without a worker, nothing happens unless the API falls back to a synchronous scrape (slower, can timeout).

**Railway:** add worker + beat from the same repo (same Dockerfile). Do **not** reuse root `railway.json` for those services — it starts Gunicorn via `migrate.sh`.

| Service | Config-as-code file | Start command |
|---------|---------------------|---------------|
| API (`event-management`) | `/railway.json` | `bash scripts/migrate.sh` |
| Celery-worker | `/railway.worker.json` | `bash scripts/celery-worker.sh` |
| Celery-Beat | `/railway.beat.json` | `bash scripts/celery-beat.sh` |

In each Celery service → **Settings → Config-as-code**: set the Railway Config File path to the file above (replace `/railway.json`). Redeploy.

**Disable HTTP healthchecks** on worker/beat (`healthcheckPath` is `null` in those JSON files). Celery does not listen on HTTP — a `/health/` check will fail even when the worker is fine. Also clear **Healthcheck Path** in the UI if it still shows `/health/`. Do **not** remove healthchecks from the API service.

**API healthcheck:** keep `/health/`. If deploy logs show `GET /health/ … 301` and Railway retries until timeout, the app was SSL-redirecting the probe. Production settings exempt `health/` / `healthz/` from `SECURE_SSL_REDIRECT` for that reason. Redeploy the API after pulling that change.

**Variables (required):** worker and beat must get the **same secrets as the API**. New Railway services do not inherit env vars automatically.

Minimum on **both** Celery-worker and Celery-Beat:

| Variable | Notes |
|----------|--------|
| `DJANGO_SECRET_KEY` | Same value as API — crash without it |
| `FERNET_KEY` | Same as API |
| `DATABASE_URL` | Same Postgres as API |
| `REDIS_URL` | Same Redis as API (broker) |
| `DJANGO_SETTINGS_MODULE` | `project.settings.production` |

Also copy any tokens the worker needs (`APIFY_API_TOKEN`, `UNIPILE_*`, Google/Microsoft OAuth client IDs, etc.).

**Axiom logs (optional):** set on **Render API** and **Railway worker + beat** (not Redis). Missing or invalid values are ignored — the app still runs.

| Variable | Where | Notes |
|----------|--------|--------|
| `AXIOM_TOKEN` | API + worker + beat | Basic ingest token (`xaat-…`) |
| `AXIOM_DATASET` | same three | e.g. `events-backend` |
| `AXIOM_SERVICE` | each service | `api` on Render; `celery-worker` / `celery-beat` on Railway |

Do not set these locally. Do not ship Redis logs.

**Easiest on Railway:** Project → **Variables** → add as **Shared Variables** (or use **Variable References** from the API service) so all three services share them. Or open Celery-worker / Celery-Beat → Variables → **Add variable** / **Raw Editor** and paste the API service’s values.

If logs show `DJANGO_SECRET_KEY must be set…`, the Celery service is missing that var — fix Variables and redeploy (no code change needed).

**Critical:** set `DJANGO_SETTINGS_MODULE=project.settings.production` on **worker and beat** (not only the API). If unset, the start scripts default to production; without `DJANGO_SECRET_KEY` that still crashes. Locally, unset module falls back to `project.settings.local` (eager tasks). Optionally set `CELERY_TASK_ALWAYS_EAGER=false` explicitly.

LinkedIn reply checks need `UNIPILE_DSN` + `UNIPILE_API_KEY`. Without them the task now no-ops (no error spam); LinkedIn reply tracking will not work until those are set.

**Mailbox push (near-real-time email replies):** Optional. Without these, the existing 5‑minute Celery poll still works. **No new Google/Microsoft OAuth scopes** — existing `gmail.readonly` / `Mail.Read` are enough. Existing connected mailboxes do **not** need to reconnect once push is configured (watches renew hourly / start on next connect).

```
# Already used for tracking links / OAuth — also used as Outlook notification base URL
API_BASE_URL=https://eventsapi.pana.space

# Full Pub/Sub topic name Google publishes Gmail watch events to
GMAIL_PUBSUB_TOPIC=projects/YOUR_GCP_PROJECT/topics/pana-gmail-push

# Shared secret appended as ?token= on webhook URLs (Pub/Sub push + Outlook)
MAILBOX_WEBHOOK_SECRET=long-random-string

# Optional; defaults to MAILBOX_WEBHOOK_SECRET (or a fixed fallback)
OUTLOOK_WEBHOOK_CLIENT_STATE=
```

Webhook URLs (public HTTPS):

- Gmail Pub/Sub push: `POST {API_BASE_URL}/api/v1/webhooks/mailbox/gmail/?token=…`
- Outlook Graph: `POST {API_BASE_URL}/api/v1/webhooks/mailbox/outlook/?token=…`

**GCP one-time setup (Gmail):**

1. Create topic `pana-gmail-push` in the same GCP project as the OAuth client (or any project you control).
2. Grant **Pub/Sub Publisher** on that topic to `serviceAccount:gmail-api-push@system.gserviceaccount.com`.
3. Create a **Push** subscription → endpoint above (OIDC optional; token query is enough for v1).
4. Set `GMAIL_PUBSUB_TOPIC` + `MAILBOX_WEBHOOK_SECRET` + `API_BASE_URL` on API + worker + beat, redeploy.
5. Reconnect a mailbox **or** wait for hourly `renew-mailbox-push-watches` / call `ensure_mailbox_push_task` after deploy.

**Microsoft:** no extra Azure portal step beyond a public `API_BASE_URL` Graph can reach (subscriptions are created per mailbox via the API).

**Email campaigns access:** Backend plan gating is off by default (`EMAIL_CAMPAIGNS_ENFORCE_PLAN` defaults false). Show/hide the UI with Vercel `NEXT_PUBLIC_EMAIL_CAMPAIGNS_ENABLED=true`. When you want Business+ Stripe checks again, set `EMAIL_CAMPAIGNS_ENFORCE_PLAN=true` on the API (optional bypass: `EMAIL_CAMPAIGNS_OPEN_TO_ALL=true`).

**Stripe Billing (Pana Outbound account):**

```
STRIPE_SECRET_KEY=
STRIPE_PUBLISHABLE_KEY=
STRIPE_WEBHOOK_SECRET=
# Keep at 0 (no free trials). Legacy subs created when this was 14 keep trial_end
# in Stripe until you upgrade / click "End trial & activate" on Plans.
STRIPE_TRIAL_DAYS=0
STRIPE_PRICE_LOOKUP_KEYS=team_business_usd_monthly,team_professional_usd_monthly,team_growth_usd_monthly
# Plan entitlements enforcement: off | soft | hard
PLAN_ENFORCEMENT_MODE=off
```

Webhook URL: `POST /api/v1/billing/stripe/webhook/`. Seed catalog: `python manage.py seed_stripe_catalog` (see `docs/billing/README.md`). Entitlements: `docs/billing/entitlements.md`.

**Render:** `render.yaml` already defines `events-celery` — set `APIFY_API_TOKEN` on both `events-api` and `events-celery`.

Validate scraping after deploy:

```bash
railway run python manage.py validate_apify_hashtag techweek
```

### Optional Variables

```bash
# React Email rendering (set automatically in Docker as /app/frontend)
# FRONTEND_DIR=/app/frontend

# Mobile push (Firebase service account JSON, one line). Same project as the mobile app.
# FIREBASE_CREDENTIALS_JSON={"type":"service_account",...}

# Email (if using email features)
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_USE_TLS=True
EMAIL_HOST_USER=your-email@gmail.com
EMAIL_HOST_PASSWORD=your-app-password
DEFAULT_FROM_EMAIL=noreply@yourdomain.com
```

## After Adding REDIS_URL

1. **Redeploy** your backend service:
   - Railway will auto-redeploy when you add variables
   - Or manually trigger: Service → Deployments → "Redeploy"

2. **Check Logs**:
   - Go to Deployments → Latest deployment → View Logs
   - Look for Redis connection messages
   - Should see successful Celery/Redis connection

3. **Test Connection** (optional):
   ```bash
   # Using Railway CLI
   railway run python manage.py shell
   ```
   Then in Python:
   ```python
   from django.core.cache import cache
   cache.set('test', 'redis-works', 60)
   print(cache.get('test'))  # Should print: redis-works
   ```

## Troubleshooting

### If Redis connection fails:

1. **Check URL format**:
   - ✅ Should start with `rediss://` (TLS) or `redis://` (non-TLS)
   - ✅ Should have `default:` username
   - ✅ Should include full token
   - ✅ Should have correct host and port

2. **Check Upstash dashboard**:
   - Verify database is active
   - Check if there are any connection limits
   - Verify token is still valid

3. **Check Railway logs**:
   - Look for connection errors
   - Check if TLS certificate issues

4. **Try non-TLS version** (if TLS fails):
   ```
   redis://default:AZVyAAIncDE2OTBkZDA3NTY2MWQ0ZGMwYjQ1OWJlNzMwYzRiNmJmOHAxMzgyNTg@dear-buffalo-38258.upstash.io:6379
   ```
   (Remove one 's' from `rediss://`)

## Your Current Setup

✅ **Redis**: Upstash (configured)
✅ **Database**: Supabase (need to add DATABASE_URL)
✅ **Backend**: Railway (deploying)
✅ **Frontend**: Vercel (deploying)

## Next Steps

1. ✅ Add `REDIS_URL` to Railway (you have the value)
2. ⏳ Add `DATABASE_URL` from Supabase
3. ⏳ Add other required environment variables
4. ⏳ Deploy and test

## Quick Copy-Paste for Railway

When adding to Railway, use this exact value (no quotes needed in Railway):

```
rediss://default:[YOUR_UPSTASH_TOKEN]@[YOUR_UPSTASH_HOST]:6379
```

**Note**: Railway might add quotes automatically - that's fine!

