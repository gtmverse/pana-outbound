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

# CORS (Vercel frontends — team Events + solo Olai)
CORS_ALLOWED_ORIGINS=https://events.pana.space,https://olai.pana.space,https://pana.space,https://www.pana.space,https://eventshare.pana.space,https://olaishare.pana.space

# Team app (emails, merge tags). Solo app for individual plan_segment links / Stripe returns.
APP_DOMAIN=https://events.pana.space
INDIVIDUAL_FRONTEND_URL=https://olai.pana.space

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

**RevenueCat (mobile IAP):**

```
REVENUECAT_WEBHOOK_AUTH=
```

Webhook URL: `POST /api/v1/billing/webhooks/revenuecat/` — set the same value as the Authorization header in the RevenueCat dashboard. Mobile purchases do **not** create Stripe subscriptions; they set `workspace.billing_source=revenuecat`.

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

### Olai lifecycle emails (HubSpot Starter)

Welcome and 24h incomplete-setup emails for Olai only (`apps/olai_lifecycle`).
Pana's own HubSpot portal (244735924) — not the per-workspace HubSpot OAuth
integration. Requires the Celery worker and beat (task `olai-lifecycle-emails`,
every 10 min).

```bash
OLAI_LIFECYCLE_EMAILS_ENABLED=true
# Release cutoff: only accounts created at/after this are eligible. Unset → nothing sends.
OLAI_LIFECYCLE_CUTOFF=2026-11-01T00:00:00Z
# Private app scopes: forms, crm.objects.contacts.read (+ .write if syncing properties)
HUBSPOT_PANA_PRIVATE_APP_TOKEN=
# Defaults already set in settings; override only to point at other forms:
# HUBSPOT_PANA_PORTAL_ID=244735924
# HUBSPOT_OLAI_WELCOME_FORM_ID=ff921344-608a-4f3d-8e70-dc3eac92ff7d
# HUBSPOT_OLAI_REMINDER_FORM_ID=4cdf41d2-8553-4cb4-9538-a7c085b54127
# Optional, once olai_* contact properties exist in HubSpot:
# HUBSPOT_OLAI_SYNC_CONTACT_PROPERTIES=true
```

- Eligibility follows the signup policy (Olai self-serve signup after the cutoff;
  no failed signups, existing-account attempts, invites or Events access requests).
  There is no signup consent checkbox. A contact with `hs_email_optout=true` is
  skipped, and HubSpot's own subscription/suppression rules still apply. No
  legal-consent options are sent, so submissions never change subscription status.

- Forms receive only `email`, with `context.pageUri=https://olai.pana.space/onboarding`.
  If the portal restricts form submission domains, allow `olai.pana.space`.
- Reminder email link (same for every user):
  `https://olai.pana.space/login?next=%2Fonboarding` — the onboarding page resumes
  at the card or payment step from server-side progress. No tokens in the link.
- Setting the token (with the flag and cutoff) turns off the legacy Olai signup
  welcome email so it never duplicates the HubSpot welcome. Events emails unchanged.
- Timeouts are reconciled against the form's submission list before any retry.
- Optional contact properties (datetime unless noted): `olai_signup_completed_at`,
  `olai_onboarding_started_at`, `olai_onboarding_card_step_done_at`,
  `olai_onboarding_completed_at`, `olai_payment_confirmed_at`, `olai_trial_started_at`,
  `olai_first_product_entry_at`; text: `olai_user_id`, `olai_first_name`,
  `olai_last_event_id`, `olai_last_event_type`, `olai_resume_step`, `olai_resume_url`.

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

