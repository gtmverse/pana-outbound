import os
import warnings
from pathlib import Path
from datetime import timedelta
import environ

from project.domain_utils import normalize_public_base_domain

try:
    from jwt.warnings import InsecureKeyLengthWarning
except ImportError:
    InsecureKeyLengthWarning = None

env = environ.Env(
    DEBUG=(bool, False)
)

BASE_DIR = Path(__file__).resolve().parent.parent.parent

# Read .env files: repo root first, then backend — later files override earlier ones.
# (Previously backend was first and root last, so a blank PERPLEXITY_API_KEY in the
# repo root .env overwrote a valid key in backend/.env and caused Perplexity 401.)
env_files = [
    os.path.join(BASE_DIR.parent, ".env"),
    os.path.join(BASE_DIR.parent, ".env.local"),
    os.path.join(BASE_DIR, ".env"),
    os.path.join(BASE_DIR, ".env.local"),
]


def _usable_env_secret(value: str) -> str:
    """Drop blanks and unexpanded Railway `${{shared.*}}` placeholders."""
    text = (value or "").strip().strip('"').strip("'")
    if not text or text.startswith("${{"):
        return ""
    return text


def _resolve_secret_from_env_files(name: str) -> str:
    """
    Per-file, last NAME= line wins; across files, a real non-empty value wins
    over a later file that sets the key blank or to a Railway placeholder.
    """
    prefix = f"{name}="
    merged = ""
    for env_file in env_files:
        if not os.path.exists(env_file):
            continue
        last_in_file = None
        try:
            with open(env_file, encoding="utf-8") as f:
                for raw in f:
                    line = raw.strip()
                    if not line or line.startswith("#"):
                        continue
                    if line.startswith(prefix):
                        last_in_file = line.split("=", 1)[1]
        except OSError:
            continue
        if last_in_file is None:
            continue
        usable = _usable_env_secret(last_in_file)
        if usable:
            merged = usable
    return merged


def _resolve_perplexity_api_key_from_env_files():
    return _resolve_secret_from_env_files("PERPLEXITY_API_KEY")


for env_file in env_files:
    if os.path.exists(env_file):
        # Later files must win (backend/.env should override repo-root .env defaults).
        environ.Env.read_env(env_file, overwrite=True)

_pplx = _resolve_perplexity_api_key_from_env_files()
if _pplx:
    os.environ["PERPLEXITY_API_KEY"] = _pplx
else:
    os.environ.pop("PERPLEXITY_API_KEY", None)

SECRET_KEY = env('DJANGO_SECRET_KEY', default='replace-me-in-production')

# Optional separate key for JWT (HS256). Use a random string of at least 32 bytes/characters
# so PyJWT is satisfied (RFC 7518). If unset, SECRET_KEY is used — short keys trigger
# InsecureKeyLengthWarning on every decode unless filtered below.
JWT_SIGNING_KEY = env('JWT_SIGNING_KEY', default='')
_JWT_SIGNING_KEY_EFFECTIVE = JWT_SIGNING_KEY or SECRET_KEY
if InsecureKeyLengthWarning and len(str(_JWT_SIGNING_KEY_EFFECTIVE).encode('utf-8')) < 32:
    warnings.filterwarnings('ignore', category=InsecureKeyLengthWarning)

DEBUG = env('DEBUG', default=False)

ALLOWED_HOSTS = env.list('ALLOWED_HOSTS', default=[])

# OpenAI (CSV column mapping, sentiment, misc helpers).
# Prefer a real key from repo-root `.env` over a Railway placeholder in backend/.env.
_openai = _resolve_secret_from_env_files("OPENAI_API_KEY") or _usable_env_secret(
    env("OPENAI_API_KEY", default="")
)
if _openai:
    os.environ["OPENAI_API_KEY"] = _openai
OPENAI_API_KEY = _openai
OPENAI_DISCOVERY_MODEL = env("OPENAI_DISCOVERY_MODEL", default="gpt-5.6")
OPENAI_EMBEDDING_MODEL = (
    env("OPENAI_EMBEDDING_MODEL", default="text-embedding-3-small") or ""
).strip() or "text-embedding-3-small"
TRUSTED_PROXY_COUNT = env.int("TRUSTED_PROXY_COUNT", default=1)
ANTHROPIC_API_KEY = (env("ANTHROPIC_API_KEY", default="") or "").strip()
# Browser noise suppression for the recording microphone: off | on | auto. "auto" measures about 1 s
# of room level at Start (the 20th-percentile 50 ms level, so early speech doesn't count) and turns
# noise suppression on only above VOICE_MIC_NOISE_THRESHOLD_DBFS. Decided once per recording; sent
# to the page in the "started" update. The measured level and the choice are stored per recording.
VOICE_MIC_NOISE_MODE = (env("VOICE_MIC_NOISE_MODE", default="auto") or "auto").strip().lower()
if VOICE_MIC_NOISE_MODE not in ("off", "on", "auto"):
    from django.core.exceptions import ImproperlyConfigured

    raise ImproperlyConfigured(f'VOICE_MIC_NOISE_MODE must be off, on or auto, not {VOICE_MIC_NOISE_MODE!r}.')
VOICE_MIC_NOISE_THRESHOLD_DBFS = env.float("VOICE_MIC_NOISE_THRESHOLD_DBFS", default=-45.0)
# Unsplash virtual-background search. https://unsplash.com/developers
# Root .env uses UNPLASH_* (missing S); accept both.
UNSPLASH_ACCESS_KEY = (
    env("UNSPLASH_ACCESS_KEY", default="")
    or env("UNPLASH_ACCESS_KEY", default="")
    or ""
).strip()
ANTHROPIC_MODEL = env("ANTHROPIC_MODEL", default="claude-sonnet-4-20250514")
SOCIAL_CARDS_AI_PROVIDER = env("SOCIAL_CARDS_AI_PROVIDER", default="openai")

# Unipile Integration settings
UNIPILE_DSN = env('UNIPILE_DSN', default='')
UNIPILE_API_KEY = env('UNIPILE_API_KEY', default='')

# Meta WhatsApp Cloud API — values come from env (Railway / .env), not hardcoded.
# Verify token must match Meta Developer Console → WhatsApp → Configuration.
WHATSAPP_VERIFY_TOKEN = env('WHATSAPP_VERIFY_TOKEN', default='').strip()
WHATSAPP_APP_SECRET = env('WHATSAPP_APP_SECRET', default='').strip()
WHATSAPP_DEFAULT_COUNTRY_CODE = env('WHATSAPP_DEFAULT_COUNTRY_CODE', default='91').strip()

# The zone a lead's wall-clock times (next follow-up) really belong to, for
# the CRMs that render a timestamp in the reader's own zone. An event's own
# timezone wins over this; blank leaves those times on UTC.
PANA_DEFAULT_TIMEZONE = env('PANA_DEFAULT_TIMEZONE', default='').strip()
META_WHATSAPP_ACCESS_TOKEN = env('META_WHATSAPP_ACCESS_TOKEN', default='').strip()
META_WHATSAPP_PHONE_NUMBER_ID = env('META_WHATSAPP_PHONE_NUMBER_ID', default='').strip()
META_WHATSAPP_WABA_ID = env('META_WHATSAPP_WABA_ID', default='').strip()
META_WHATSAPP_DISPLAY_NUMBER = env('META_WHATSAPP_DISPLAY_NUMBER', default='').strip()

# Platform admin portal (in-app staff UI — not Django admin)
PLATFORM_ADMIN_PORTAL_ENABLED = env.bool("PLATFORM_ADMIN_PORTAL_ENABLED", default=True)
PLATFORM_ADMIN_EMAILS = env("PLATFORM_ADMIN_EMAILS", default="")

# Auth: when false, block open /auth/signup/ and new Google account creation.
# Sales/onboarding may pass signup_access_key; workspace invite signup stays open.
PUBLIC_SIGNUP_ENABLED = env.bool("PUBLIC_SIGNUP_ENABLED", default=False)
SIGNUP_ACCESS_KEY = (env("SIGNUP_ACCESS_KEY", default="") or "").strip()

# Workspace credits: raw usage × multiplier → single credit currency.
# Multipliers are snapshotted on each ledger row so rate changes do not rewrite history.
#
# Product actions (lead_enrich_*, outbound_*) are the customer-facing
# burn meter. Vendor keys (apollo_*, openai_tokens, …) remain for COGS / non-product
# paths; when PRODUCT_CREDITS_PRIMARY is on, vendor debits are skipped inside those
# product features so customers are not double-charged.
CREDIT_RATES = {
    # Product rate card (credits per action)
    "lead_enrich": {"unit": "call", "multiplier": "3"},
    "lead_enrich_phone": {"unit": "call", "multiplier": "10"},
    # Outbound autopilot
    "outbound_company_analyze": {"unit": "call", "multiplier": "5"},
    "outbound_sequence_write": {"unit": "call", "multiplier": "2"},
    "outbound_prospect_unlock": {"unit": "call", "multiplier": "2"},
    "outbound_ai_personalize": {"unit": "call", "multiplier": "1"},
    "outbound_reply_ai": {"unit": "call", "multiplier": "1"},
    "outbound_agent_command": {"unit": "call", "multiplier": "1"},
    # Vendor / COGS rates
    "apollo_people_match": {"unit": "call", "multiplier": "1"},
    "apollo_email_reveal": {"unit": "call", "multiplier": "1"},
    "apollo_phone_reveal": {"unit": "call", "multiplier": "8"},
    "apollo_org_enrich": {"unit": "call", "multiplier": "1"},
    "openai_tokens": {"unit": "token", "multiplier": "0.001"},
    "anthropic_tokens": {"unit": "token", "multiplier": "0.001"},
    "apify_compute_unit": {"unit": "compute_unit", "multiplier": "10"},
}
# Outbound autopilot
OUTBOUND_AI_MODEL = env("OUTBOUND_AI_MODEL", default="gpt-5.6")
OUTBOUND_APOLLO_CACHE_DAYS = env.int("OUTBOUND_APOLLO_CACHE_DAYS", default=90)
# Hard cap on prospects one campaign processes per autopilot tick.
OUTBOUND_MAX_LEADS_PER_TICK = env.int("OUTBOUND_MAX_LEADS_PER_TICK", default=25)
# Low-balance alerts fire when the workspace balance drops under these credits.
OUTBOUND_LOW_BALANCE_ALERT = env.int("OUTBOUND_LOW_BALANCE_ALERT", default=100)
# Local sandbox (honoured only when DEBUG): fake AI / Apollo so the whole flow
# runs without paid APIs. See apps/outbound/services/sandbox.py.
OUTBOUND_FAKE_AI = env.bool("OUTBOUND_FAKE_AI", default=False)
OUTBOUND_FAKE_APOLLO = env.bool("OUTBOUND_FAKE_APOLLO", default=False)
# Local dev mail server (scripts/dev_mail_server.py): allow SMTP mailboxes on
# localhost. Honoured only when DEBUG; production keeps the SSRF guard.
SMTP_ALLOW_LOCAL_HOSTS = env.bool("SMTP_ALLOW_LOCAL_HOSTS", default=False)
# When true: debit flat product rates for OCR / enrich / discovery, skip vendor
# token/Apollo ledger rows for those features, and stop enforcing badge_scans
# count quotas (credits are the spend meter).
PRODUCT_CREDITS_PRIMARY = env.bool("PRODUCT_CREDITS_PRIMARY", default=True)
# Pana Olai Free plan. On (default): new Olai signups skip the payment step and
# land on the Free plan; they upgrade later from Settings → Plans.
# Off: unpaid Olai workspaces are held on the subscription paywall.
OLAI_FREE_PLAN_ENABLED = env.bool("OLAI_FREE_PLAN_ENABLED", default=True)


INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'corsheaders',
    'rest_framework',
    'rest_framework_simplejwt',
    'rest_framework_simplejwt.token_blacklist',
    'drf_spectacular',
    'django_ratelimit',
    'apps.users.apps.UsersConfig',
    'apps.workspaces',
    'apps.leads',
    'apps.integrations',
    'apps.onboarding',
    'apps.tags',
    'apps.attachments',
    'apps.teams',
    'apps.roles',
    'apps.tasks',
    'apps.custom_fields',
    'apps.emails',
    'apps.email_campaigns',
    'apps.linkedin_campaigns',
    'apps.whatsapp',
    'channels',
    'apps.notifications',
    'apps.billing',
    'apps.developers.apps.DevelopersConfig',
    'apps.platform.apps.PlatformConfig',
    'apps.olai_lifecycle',
    'apps.outbound',
]

# Suppress django-ratelimit warnings when using non-shared cache
SILENCED_SYSTEM_CHECKS = ['django_ratelimit.E003', 'django_ratelimit.W001']

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'corsheaders.middleware.CorsMiddleware',  # CORS middleware should be as high as possible
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'project.api.middleware.ApiVersionMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'project.urls'

# Custom User Model
AUTH_USER_MODEL = 'users.User'

# Database
# Default to SQLite for local development, override with DATABASE_URL for production
DATABASES = {
    'default': env.db('DATABASE_URL', default='sqlite:///db.sqlite3')
}

_default_engine = DATABASES.get('default', {}).get('ENGINE', '')
if _default_engine == 'django.db.backends.postgresql':
    DATABASES['default']['CONN_MAX_AGE'] = env.int('DB_CONN_MAX_AGE', default=60)
    DATABASES['default']['CONN_HEALTH_CHECKS'] = True
    # Server-side cursors break behind PgBouncer / RDS Proxy (InvalidCursorName).
    DATABASES['default']['DISABLE_SERVER_SIDE_CURSORS'] = env.bool(
        'DB_DISABLE_SERVER_SIDE_CURSORS', default=True
    )

# Redis
REDIS_URL = env('REDIS_URL', default='redis://redis:6379/0')

# Django Channels
ASGI_APPLICATION = 'project.asgi.application'

# redis-py 8 made socket_timeout default to 5 s: exactly how long channels_redis blocks in
# BZPOPMIN on each websocket's channel read. Every read then timed out and crashed the consumer
# ("Timeout reading from redis"). Keep the read timeout well above that blocking wait.
CHANNEL_REDIS_SOCKET_TIMEOUT = 30


def channel_redis_host(url):
    return {'address': url, 'socket_timeout': CHANNEL_REDIS_SOCKET_TIMEOUT}


CHANNEL_LAYERS = {
    'default': {
        'BACKEND': 'channels_redis.core.RedisChannelLayer',
        'CONFIG': {
            'hosts': [channel_redis_host(REDIS_URL)],
        },
    }
}

# Celery Configuration
CELERY_BROKER_URL = REDIS_URL
CELERY_RESULT_BACKEND = REDIS_URL
CELERY_ACCEPT_CONTENT = ['json']
CELERY_TASK_SERIALIZER = 'json'
CELERY_RESULT_SERIALIZER = 'json'
CELERY_TIMEZONE = 'UTC'
CELERY_TASK_ALWAYS_EAGER = env.bool(
    'CELERY_TASK_ALWAYS_EAGER',
    default=os.environ.get('DJANGO_SETTINGS_MODULE', '').endswith('local')
)
CELERY_TASK_EAGER_PROPAGATES = env.bool('CELERY_TASK_EAGER_PROPAGATES', default=True)

from celery.schedules import crontab

# Celery Beat: periodic tasks (run: celery -A project beat -l info)
WHATSAPP_MAX_SENDS_PER_TICK = env.int('WHATSAPP_MAX_SENDS_PER_TICK', default=500)

CELERY_BEAT_SCHEDULE = {
    'send-daily-digest-emails': {
        'task': 'apps.notifications.tasks.send_daily_digest_emails',
        'schedule': crontab(hour=8, minute=0),
    },
    'hubspot-auto-sync-contacts': {
        'task': 'integrations.sync_hubspot_contacts_auto',
        'schedule': 1800,
    },
    'attio-auto-sync-contacts': {
        'task': 'integrations.sync_attio_contacts_auto',
        'schedule': 1800,
    },
    'zoho-crm-auto-sync-contacts': {
        'task': 'integrations.sync_zoho_crm_contacts_auto',
        'schedule': 1800,
    },
    'chili-piper-verify-connections': {
        'task': 'integrations.verify_chili_piper_connections',
        'schedule': crontab(hour=3, minute=15),  # daily
    },
    'zoho-crm-renew-webhooks': {
        'task': 'integrations.renew_zoho_crm_webhooks',
        'schedule': 10800,  # every 3 hours; channels last a day, renewed with 12h left
    },
    'cleanup-expired-notifications': {
        'task': 'apps.notifications.tasks.cleanup_expired_notifications',
        'schedule': 86400,  # daily
    },
    'process-due-account-deletions': {
        'task': 'apps.users.tasks.process_due_account_deletions',
        'schedule': 3600,  # hourly
    },
    'process-due-sequence-enrollments': {
        'task': 'apps.email_campaigns.tasks.process_due_sequence_enrollments',
        'schedule': 60,
    },
    # Legacy one-time broadcasts are unshipped; do not tick sends.
    'process-sequence-reply-checks': {
        'task': 'apps.email_campaigns.tasks.process_sequence_reply_checks',
        'schedule': 300,  # every 5 minutes (backup; push is primary when configured)
    },
    'renew-mailbox-push-watches': {
        'task': 'apps.email_campaigns.tasks.renew_mailbox_push_watches',
        'schedule': 3600,  # hourly — renew Gmail watches / Outlook subscriptions
    },
    'sync-audience-sequence-enrollments': {
        'task': 'apps.email_campaigns.tasks.sync_audience_sequence_enrollments',
        'schedule': 300,  # every 5 minutes — keep list/view audiences in sync
    },
    'refresh-expiring-mailbox-tokens': {
        'task': 'apps.email_campaigns.tasks.refresh_expiring_mailbox_tokens',
        'schedule': 3600,  # every hour — proactive OAuth refresh + heal transient errors
    },
    'reset-daily-send-counters': {
        'task': 'apps.email_campaigns.tasks.reset_daily_send_counters',
        'schedule': crontab(hour=0, minute=0),
    },
    'process-due-linkedin-sequence-enrollments': {
        # Runs every minute during send windows. Set LINKEDIN_ENROLLMENT_CRON=* * * * * to run always.
        # Or use minute=*/1 to tick every 60s during business hours.
        'task': 'apps.linkedin_campaigns.tasks.process_due_linkedin_sequence_enrollments',
        'schedule': crontab(
            minute=env.str('LINKEDIN_ENROLLMENT_CRON_MINUTE', default='*/1'),
            hour=env.str('LINKEDIN_ENROLLMENT_CRON_HOUR', default='*'),        # all hours; restrict e.g. '7-22'
        ),
    },
    'sync-linkedin-audience-sequence-enrollments': {
        # Every 5 minutes — keep list/view audiences in sync for active campaigns.
        'task': 'apps.linkedin_campaigns.tasks.sync_linkedin_audience_sequence_enrollments',
        'schedule': crontab(
            minute=env.str('LINKEDIN_AUDIENCE_SYNC_CRON_MINUTE', default='*/5'),
            hour=env.str('LINKEDIN_AUDIENCE_SYNC_CRON_HOUR', default='*'),
        ),
    },
    'process-linkedin-sequence-reply-checks': {
        # Runs every 5 minutes to check for replies via Unipile.
        'task': 'apps.linkedin_campaigns.tasks.process_linkedin_sequence_reply_checks',
        'schedule': crontab(
            minute=env.str('LINKEDIN_REPLY_CHECK_CRON_MINUTE', default='*/5'),
            hour=env.str('LINKEDIN_REPLY_CHECK_CRON_HOUR', default='*'),
        ),
    },
    'reset-linkedin-daily-send-counters': {
        # Resets daily send counts at midnight in LINKEDIN_RESET_HOUR (default 00:00 UTC).
        'task': 'apps.linkedin_campaigns.tasks.reset_linkedin_daily_send_counters',
        'schedule': crontab(
            hour=env.int('LINKEDIN_RESET_HOUR', default=0),
            minute=env.int('LINKEDIN_RESET_MINUTE', default=0),
        ),
    },
    'process-due-lead-follow-up-reminders': {
        'task': 'apps.leads.tasks.process_due_lead_follow_up_reminders',
        'schedule': 300,  # every 5 minutes: the 1-hour-before reminder goes out on time
    },
    'process-whatsapp-campaign-enrollments': {
        'task': 'apps.whatsapp.tasks.process_whatsapp_campaign_enrollments',
        'schedule': crontab(
            minute=env.str('WHATSAPP_ENROLLMENT_CRON_MINUTE', default='*'),
            hour=env.str('WHATSAPP_ENROLLMENT_CRON_HOUR', default='*'),
        ),
    },
    'ensure-plan-credit-grants': {
        'task': 'apps.billing.tasks.ensure_all_plan_credit_grants',
        # Daily 01:00 UTC — top up / grant plan AI credits for the current period
        'schedule': crontab(hour=1, minute=0),
    },
    'outbound-autopilot-tick': {
        'task': 'apps.outbound.tasks.run_active_autopilot_campaigns',
        'schedule': 900,  # every 15 minutes
    },
    'outbound-resume-out-of-office': {
        'task': 'apps.outbound.reply_tasks.resume_out_of_office',
        'schedule': 3600,  # hourly
    },
    'olai-lifecycle-emails': {
        'task': 'apps.olai_lifecycle.tasks.process_lifecycle_emails',
        # Queue due 24h reminders, retry / reconcile pending sends.
        'schedule': 600,
    },
}

# REST Framework
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': (
        'apps.users.authentication.PatSkippingJWTAuthentication',
        'apps.developers.authentication.WorkspaceAccessTokenAuthentication',
    ),
    'DEFAULT_PERMISSION_CLASSES': (
        'rest_framework.permissions.IsAuthenticated',
    ),
    'DEFAULT_PAGINATION_CLASS': 'rest_framework.pagination.PageNumberPagination',
    'PAGE_SIZE': 20,
    'DEFAULT_SCHEMA_CLASS': 'drf_spectacular.openapi.AutoSchema',
    # Disable CSRF for API endpoints (handled by CORS)
    'DEFAULT_RENDERER_CLASSES': [
        'rest_framework.renderers.JSONRenderer',
    ],
    'DEFAULT_PARSER_CLASSES': [
        'rest_framework.parsers.JSONParser',
    ],
}

# JWT Settings
# Note: ACCESS_TOKEN_LIFETIME is for security (short-lived access tokens)
# REFRESH_TOKEN_LIFETIME is what keeps users logged in (session duration)
#
# Do NOT enable ROTATE_REFRESH_TOKENS + BLACKLIST_AFTER_ROTATION together with
# NextAuth: parallel /api/auth/session refreshes (multi-tab, serverless) race,
# blacklist the still-in-flight refresh token, and log users out every ~2h
# when the access token expires.
SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(hours=2),  # Short-lived for security, auto-refreshes
    'REFRESH_TOKEN_LIFETIME': timedelta(days=90),  # Users stay logged in for 90 days
    'ROTATE_REFRESH_TOKENS': False,
    'BLACKLIST_AFTER_ROTATION': False,
    'UPDATE_LAST_LOGIN': True,
    'ALGORITHM': 'HS256',
    'SIGNING_KEY': _JWT_SIGNING_KEY_EFFECTIVE,
    'AUTH_HEADER_TYPES': ('Bearer',),
    'AUTH_HEADER_NAME': 'HTTP_AUTHORIZATION',
    'USER_ID_FIELD': 'id',
    'USER_ID_CLAIM': 'user_id',
    'AUTH_TOKEN_CLASSES': ('rest_framework_simplejwt.tokens.AccessToken',),
    'TOKEN_TYPE_CLAIM': 'token_type',
}

# OpenAPI/Swagger
SPECTACULAR_SETTINGS = {
    'TITLE': 'Pana Outbound API',
    'DESCRIPTION': 'Authentication & Onboarding API',
    'VERSION': '1.0.0',
    'SERVE_INCLUDE_SCHEMA': False,
}

# URL-prefix API versioning (/api/v1/, future /api/v2/). See docs/API_VERSIONING.md.
API_VERSIONING = {
    'SUPPORTED_VERSIONS': ['v1'],
    'DEFAULT_VERSION': 'v1',
    'LEGACY_SUCCESSOR': '/api/v1/users/',
}

# Email Configuration
EMAIL_BACKEND = env('EMAIL_BACKEND', default='django.core.mail.backends.console.EmailBackend')
EMAIL_HOST = env('EMAIL_HOST', default='smtp.gmail.com')
EMAIL_PORT = env.int('EMAIL_PORT', default=587)
EMAIL_USE_TLS = env.bool('EMAIL_USE_TLS', default=True)
EMAIL_HOST_USER = env('EMAIL_HOST_USER', default='')
EMAIL_HOST_PASSWORD = env('EMAIL_HOST_PASSWORD', default='')
DEFAULT_FROM_EMAIL = env('DEFAULT_FROM_EMAIL', default='noreply@eventgrowth.com')

# OAuth Configuration
# Calendar + mobile token verification read settings.GOOGLE_OAUTH_CLIENT_ID / _SECRET.
# Prefer GOOGLE_CLIENT_* (same names as NextAuth / Vercel). GOOGLE_OAUTH_* is a legacy alias.
# When both pairs are set, use one pair only — never mix ID from one env var with secret from another.
_GOOGLE_OAUTH_ID = env('GOOGLE_OAUTH_CLIENT_ID', default='').strip()
_GOOGLE_LOGIN_ID = env('GOOGLE_CLIENT_ID', default='').strip()
_GOOGLE_IOS_ID = env('GOOGLE_IOS_CLIENT_ID', default='').strip()
_GOOGLE_ANDROID_ID = env('GOOGLE_ANDROID_CLIENT_ID', default='').strip()
_GOOGLE_OAUTH_SECRET = env('GOOGLE_OAUTH_CLIENT_SECRET', default='').strip()
_GOOGLE_LOGIN_SECRET = env('GOOGLE_CLIENT_SECRET', default='').strip()
if _GOOGLE_LOGIN_ID:
    GOOGLE_OAUTH_CLIENT_ID = _GOOGLE_LOGIN_ID
    GOOGLE_OAUTH_CLIENT_SECRET = _GOOGLE_LOGIN_SECRET
else:
    GOOGLE_OAUTH_CLIENT_ID = _GOOGLE_OAUTH_ID
    GOOGLE_OAUTH_CLIENT_SECRET = _GOOGLE_OAUTH_SECRET
# Web client ID is the usual `aud` when mobile SDK uses webClientId; include platform IDs if needed.
GOOGLE_ALLOWED_AUDIENCES = [
    x
    for x in {
        _GOOGLE_OAUTH_ID,
        _GOOGLE_LOGIN_ID,
        _GOOGLE_IOS_ID,
        _GOOGLE_ANDROID_ID,
    }
    if x
]
MICROSOFT_OAUTH_CLIENT_ID = env('MICROSOFT_OAUTH_CLIENT_ID', default='').strip()
MICROSOFT_OAUTH_CLIENT_SECRET = env('MICROSOFT_OAUTH_CLIENT_SECRET', default='').strip()
# Use your Azure AD tenant ID for single-tenant apps, or 'common' for multi-tenant.
MICROSOFT_OAUTH_TENANT_ID = env('MICROSOFT_OAUTH_TENANT_ID', default='common').strip()

# Calendly Integration Settings
CALENDLY_CLIENT_ID = env('CALENDLY_CLIENT_ID', default='')
CALENDLY_CLIENT_SECRET = env('CALENDLY_CLIENT_SECRET', default='')
CALENDLY_WEBHOOK_SIGNING_KEY = env('CALENDLY_WEBHOOK_SIGNING_KEY', default='')
# Separate Calendly OAuth app for Olai (redirect: /api/v1/integrations/calendly/olai/callback/).
# Blank → Olai connects through the default Calendly app above.
CALENDLY_OLAI_CLIENT_ID = env('CALENDLY_OLAI_CLIENT_ID', default='')
CALENDLY_OLAI_CLIENT_SECRET = env('CALENDLY_OLAI_CLIENT_SECRET', default='')
CALENDLY_OLAI_WEBHOOK_SIGNING_KEY = env('CALENDLY_OLAI_WEBHOOK_SIGNING_KEY', default='')
# Chili Piper Edge API base — blank uses https://fire.chilipiper.com/api/fire-edge.
CHILI_PIPER_API_BASE_URL = env('CHILI_PIPER_API_BASE_URL', default='')

# Cal.com OAuth 2.0 Integration
# Create an OAuth app at https://app.cal.com/settings/developer/oauth-clients
CAL_CLIENT_ID = env('CAL_CLIENT_ID', default='').strip()
CAL_CLIENT_SECRET = env('CAL_CLIENT_SECRET', default='').strip()
# Full callback URL registered in your Cal.com OAuth app
# e.g. https://your-api.example.com/api/v1/integrations/cal-com/callback/
CAL_REDIRECT_URI = env('CAL_REDIRECT_URI', default='').strip()
# Base URL of the Cal.com API (default: https://api.cal.com/v2)
CAL_API_BASE_URL = env('CAL_API_BASE_URL', default='https://api.cal.com/v2').strip()
# OAuth authorize URL (default: https://app.cal.com/oauth2/authorize)
CAL_OAUTH_AUTHORIZE_URL = env('CAL_OAUTH_AUTHORIZE_URL', default='https://app.cal.com/oauth2/authorize').strip()
# OAuth token URL (default: https://api.cal.com/oauth/token)
CAL_OAUTH_TOKEN_URL = env('CAL_OAUTH_TOKEN_URL', default='https://api.cal.com/oauth/token').strip()
# Webhook secret — set in https://app.cal.com/settings/developer/webhooks
CAL_WEBHOOK_SECRET = env('CAL_WEBHOOK_SECRET', default='').strip()

# Apollo.io API
APOLLO_API_KEY = env('APOLLO_API_KEY', default='')

# Email campaigns: UI gated by NEXT_PUBLIC_EMAIL_CAMPAIGNS_ENABLED.
# Plan checks are off until EMAIL_CAMPAIGNS_ENFORCE_PLAN=true.
EMAIL_CAMPAIGNS_ENFORCE_PLAN = env.bool('EMAIL_CAMPAIGNS_ENFORCE_PLAN', default=False)
EMAIL_CAMPAIGNS_OPEN_TO_ALL = env.bool('EMAIL_CAMPAIGNS_OPEN_TO_ALL', default=False)

# Plan entitlements enforcement: off | soft (log + allow) | hard (block)
PLAN_ENFORCEMENT_MODE = env('PLAN_ENFORCEMENT_MODE', default='off').strip().lower()
RESEND_API_KEY = env('RESEND_API_KEY', default='')
# Note: If using Resend test API key, use 'onboarding@resend.dev' as from email
# For production, use a verified domain email like 'noreply@yourdomain.com'
RESEND_FROM_EMAIL = env('RESEND_FROM_EMAIL', default='no-reply@pana.space')

# Firebase Cloud Messaging — service account JSON (Railway) or a file path (local).
# Either is enough. When both are empty, device registration still works and pushes are skipped.
FIREBASE_CREDENTIALS_JSON = env('FIREBASE_CREDENTIALS_JSON', default='')
FIREBASE_CREDENTIALS_PATH = env('FIREBASE_CREDENTIALS_PATH', default='')

# Google Maps API
GOOGLE_MAPS_API_KEY = env('GOOGLE_MAPS_API_KEY', default='')

# HubSpot CRM Integration (OAuth 2.0)
HUBSPOT_CLIENT_ID = env('HUBSPOT_CLIENT_ID', default='')
HUBSPOT_CLIENT_SECRET = env('HUBSPOT_CLIENT_SECRET', default='')

# Olai lifecycle emails via Pana's own HubSpot (Starter) portal.
# Separate from the per-workspace HubSpot OAuth integration above.
OLAI_LIFECYCLE_EMAILS_ENABLED = env.bool('OLAI_LIFECYCLE_EMAILS_ENABLED', default=False)
# ISO-8601 datetime; only accounts created at or after this are eligible.
# Unset → no account is eligible (nothing syncs or sends).
OLAI_LIFECYCLE_CUTOFF = env('OLAI_LIFECYCLE_CUTOFF', default='')
# Portal and form ids are not secrets; the private app token is, and nothing
# is sent without it.
HUBSPOT_PANA_PORTAL_ID = env('HUBSPOT_PANA_PORTAL_ID', default='244735924')
HUBSPOT_PANA_PRIVATE_APP_TOKEN = env('HUBSPOT_PANA_PRIVATE_APP_TOKEN', default='')
HUBSPOT_OLAI_WELCOME_FORM_ID = env(
    'HUBSPOT_OLAI_WELCOME_FORM_ID', default='ff921344-608a-4f3d-8e70-dc3eac92ff7d'
)
HUBSPOT_OLAI_REMINDER_FORM_ID = env(
    'HUBSPOT_OLAI_REMINDER_FORM_ID', default='4cdf41d2-8553-4cb4-9538-a7c085b54127'
)
# Forms accept only `email`. Turn on once the olai_* contact properties exist
# in HubSpot to also sync milestones and the resume link to the contact.
HUBSPOT_OLAI_SYNC_CONTACT_PROPERTIES = env.bool(
    'HUBSPOT_OLAI_SYNC_CONTACT_PROPERTIES', default=False
)
# Staging only: lets `manage.py olai_lifecycle_report --backdate-hours` move a
# test user's created_at to simulate the 24h wait. Never enable in production.
OLAI_LIFECYCLE_ALLOW_BACKDATE = env.bool('OLAI_LIFECYCLE_ALLOW_BACKDATE', default=False)

# Attio CRM Integration (OAuth 2.0)
ATTIO_CLIENT_ID = env('ATTIO_CLIENT_ID', default='')
ATTIO_CLIENT_SECRET = env('ATTIO_CLIENT_SECRET', default='')
ATTIO_REDIRECT_URI = env('ATTIO_REDIRECT_URI', default='')

# Pipedrive CRM Integration (OAuth 2.0)
PIPEDRIVE_CLIENT_ID = env('PIPEDRIVE_CLIENT_ID', default='')
PIPEDRIVE_CLIENT_SECRET = env('PIPEDRIVE_CLIENT_SECRET', default='')
PIPEDRIVE_REDIRECT_URI = env('PIPEDRIVE_REDIRECT_URI', default='')

# Salesforce CRM
SALESFORCE_CLIENT_ID = env('SALESFORCE_CLIENT_ID', default='')
SALESFORCE_CLIENT_SECRET = env('SALESFORCE_CLIENT_SECRET', default='')
SALESFORCE_REDIRECT_URI = env('SALESFORCE_REDIRECT_URI', default='')

# Zoho CRM Integration (OAuth 2.0)
# Create a server-based app at https://api-console.zoho.com/
ZOHO_CRM_CLIENT_ID = env('ZOHO_CRM_CLIENT_ID', default='')
ZOHO_CRM_CLIENT_SECRET = env('ZOHO_CRM_CLIENT_SECRET', default='')
# Optional documentation-only default; OAuth redirect_uri is sent per connect request
ZOHO_CRM_REDIRECT_URI = env('ZOHO_CRM_REDIRECT_URI', default='')
ZOHO_CRM_WEBHOOK_TOKEN = env('ZOHO_CRM_WEBHOOK_TOKEN', default='')

# Microsoft Dynamics 365 CRM Integration (OAuth 2.0)
MICROSOFT_DYNAMICS_365_CLIENT_ID = env('MICROSOFT_DYNAMICS_365_CLIENT_ID', default='')
MICROSOFT_DYNAMICS_365_CLIENT_SECRET = env('MICROSOFT_DYNAMICS_365_CLIENT_SECRET', default='')

# Integration platform — comma-separated provider keys; empty = all manifests enabled
ENABLED_INTEGRATIONS = env('ENABLED_INTEGRATIONS', default='')
# When true, inbound integration webhooks are queued to Celery after idempotency claim
INTEGRATIONS_ASYNC_WEBHOOKS = env.bool('INTEGRATIONS_ASYNC_WEBHOOKS', default=False)

# Stripe Billing (Pana Outbound account — not the GTM agency account)
STRIPE_SECRET_KEY = env('STRIPE_SECRET_KEY', default='').strip()
STRIPE_PUBLISHABLE_KEY = env('STRIPE_PUBLISHABLE_KEY', default='').strip()
STRIPE_WEBHOOK_SECRET = env('STRIPE_WEBHOOK_SECRET', default='').strip()
# Comma-separated Price lookup_keys offered at checkout (first = default)
STRIPE_PRICE_LOOKUP_KEYS = env.list(
    'STRIPE_PRICE_LOOKUP_KEYS',
    default=['team_business_usd_monthly'],
)
STRIPE_TRIAL_DAYS = env.int('STRIPE_TRIAL_DAYS', default=0)

# RevenueCat mobile IAP webhooks — Authorization header value configured in RC dashboard
REVENUECAT_WEBHOOK_AUTH = env('REVENUECAT_WEBHOOK_AUTH', default='').strip()

FRONTEND_URL = env('FRONTEND_URL', default='').strip().rstrip('/')
APP_DOMAIN = (
    env('APP_DOMAIN', default='').strip().rstrip('/')
    or FRONTEND_URL
    or 'http://localhost:3000'
)
# Solo / Olai product UI (olai.pana.space). Empty → fall back to APP_DOMAIN.
INDIVIDUAL_FRONTEND_URL = env('INDIVIDUAL_FRONTEND_URL', default='').strip().rstrip('/')

# django-ipware v3 — trusted proxy count for Railway/Render (single hop)
IPWARE_META_PRECEDENCE_ORDER = (
    'HTTP_X_FORWARDED_FOR',
    'REMOTE_ADDR',
)
IPWARE_TRUSTED_PROXY_COUNT = env.int('IPWARE_TRUSTED_PROXY_COUNT', default=1)
GEOIP_DB_PATH = env('GEOIP_DB_PATH', default='')
# Path to frontend/ for React Email render bridge (defaults to repo sibling of backend/)
FRONTEND_DIR = env('FRONTEND_DIR', default='')
EMAIL_RENDER_TIMEOUT_SECONDS = env.int('EMAIL_RENDER_TIMEOUT_SECONDS', default=30)
ACCOUNT_DELETION_GRACE_PERIOD_DAYS = env.int('ACCOUNT_DELETION_GRACE_PERIOD_DAYS', default=7)
PUBLIC_BASE_DOMAIN = normalize_public_base_domain(
    env('PUBLIC_BASE_DOMAIN', default='').strip()
)
SHARE_DOMAIN = normalize_public_base_domain(
    env('SHARE_DOMAIN', default='').strip()
    or env('NEXT_PUBLIC_SHARE_DOMAIN', default='').strip()
)
SHARE_CNAME_TARGET = normalize_public_base_domain(
    env('SHARE_CNAME_TARGET', default='').strip()
)
VERCEL_API_TOKEN = env('VERCEL_API_TOKEN', default='').strip()
VERCEL_SHARE_PROJECT_ID = env('VERCEL_SHARE_PROJECT_ID', default='').strip()
# Optional: Override callback URL (useful for ngrok or production)
CALENDLY_CALLBACK_URL = env('CALENDLY_CALLBACK_URL', default='')
# Optional: API public base URL (e.g. https://eventsapi.pana.space) for OAuth callbacks
# when request.build_absolute_uri would be wrong (e.g. behind a proxy). Callback = API_BASE_URL + /api/v1/integrations/calendly/callback/
# Also required for email open/click/unsubscribe links in outbound campaign mail.
API_BASE_URL = env('API_BASE_URL', default='').strip().rstrip('/')
if not API_BASE_URL and DEBUG:
    # Local default so tracking pixels / unsubscribe never ship as relative URLs.
    API_BASE_URL = 'http://localhost:8000'

# Mailbox push (near-real-time reply detection). Optional — polling still runs every 5m.
# Gmail: full Pub/Sub topic name, e.g. projects/my-gcp/topics/pana-gmail-push
# Grant publish to serviceAccount:gmail-api-push@system.gserviceaccount.com on that topic.
# Pub/Sub push endpoint: {API_BASE_URL}/api/v1/webhooks/mailbox/gmail/?token=...
# Outlook: Graph subscription notificationUrl uses API_BASE_URL + /api/v1/webhooks/mailbox/outlook/
GMAIL_PUBSUB_TOPIC = env('GMAIL_PUBSUB_TOPIC', default='').strip()
MAILBOX_WEBHOOK_SECRET = env('MAILBOX_WEBHOOK_SECRET', default='').strip()
OUTLOOK_WEBHOOK_CLIENT_STATE = env('OUTLOOK_WEBHOOK_CLIENT_STATE', default='').strip()

# OAuth Token Encryption - Fernet Key
# Fernet keys are base64-encoded strings (44 characters)
# Fernet() constructor accepts either:
#   - A base64-encoded string (which it decodes internally)
#   - Raw 32-byte key (bytes)
# We store it as a string in .env, so we keep it as a string
FERNET_KEY = env('FERNET_KEY', default='')
if not FERNET_KEY:
    from cryptography.fernet import Fernet
    FERNET_KEY = Fernet.generate_key().decode('utf-8')  # Convert bytes to string for storage
else:
    # If from .env, it's already a base64-encoded string
    # Fernet() will handle the decoding internally
    if isinstance(FERNET_KEY, bytes):
        # If somehow it's bytes, convert to string
        FERNET_KEY = FERNET_KEY.decode('utf-8')

# Optional previous key(s) for rotation (comma-separated). Decrypt tries all;
# encrypt always uses FERNET_KEY. Needed when rotating encryption keys without
# reconnecting every mailbox / CRM integration.
FERNET_KEY_PREVIOUS = env('FERNET_KEY_PREVIOUS', default='')
if isinstance(FERNET_KEY_PREVIOUS, bytes):
    FERNET_KEY_PREVIOUS = FERNET_KEY_PREVIOUS.decode('utf-8')

# Security Settings
SECURE_SSL_REDIRECT = env.bool('SECURE_SSL_REDIRECT', default=False)
SESSION_COOKIE_SECURE = env.bool('SESSION_COOKIE_SECURE', default=False)
CSRF_COOKIE_SECURE = env.bool('CSRF_COOKIE_SECURE', default=False)
SESSION_COOKIE_SAMESITE = 'Lax'
CSRF_COOKIE_SAMESITE = 'Lax'
SECURE_BROWSER_XSS_FILTER = False
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = 'strict-origin-when-cross-origin'
X_FRAME_OPTIONS = 'DENY'

# CORS Settings
CORS_ALLOWED_ORIGINS = env.list(
    'CORS_ALLOWED_ORIGINS',
    default=[
        'http://localhost:3000',
        'http://127.0.0.1:3000',
        'http://localhost:3002',
        'http://127.0.0.1:3002',
    ]
)

if PUBLIC_BASE_DOMAIN:
    import re as _re

    _share_base = SHARE_DOMAIN or PUBLIC_BASE_DOMAIN
    CORS_ALLOWED_ORIGIN_REGEXES = [
        _re.compile(rf'^https://[\w-]+\.{_re.escape(PUBLIC_BASE_DOMAIN)}$'),
        _re.compile(rf'^http://[\w-]+\.{_re.escape(PUBLIC_BASE_DOMAIN)}(?::\d+)?$'),
    ]
    if _share_base and _share_base != PUBLIC_BASE_DOMAIN:
        CORS_ALLOWED_ORIGIN_REGEXES.extend([
            _re.compile(rf'^https://[\w-]+\.{_re.escape(_share_base)}$'),
            _re.compile(rf'^http://[\w-]+\.{_re.escape(_share_base)}(?::\d+)?$'),
        ])
else:
    CORS_ALLOWED_ORIGIN_REGEXES = []

# Allow credentials (cookies, authorization headers)
CORS_ALLOW_CREDENTIALS = True

# Allowed headers
CORS_ALLOW_HEADERS = [
    'accept',
    'accept-encoding',
    'authorization',
    'content-type',
    'dnt',
    'origin',
    'user-agent',
    'x-csrftoken',
    'x-requested-with',
]

# Allowed methods
CORS_ALLOW_METHODS = [
    'DELETE',
    'GET',
    'OPTIONS',
    'PATCH',
    'POST',
    'PUT',
]

# Templates
TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [os.path.join(BASE_DIR, 'templates')],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

# Cache Configuration (for rate limiting)
# Try to use Redis if available, otherwise use dummy cache (rate limiting will be disabled)
CACHES = {
    'default': {
        'BACKEND': 'django.core.cache.backends.dummy.DummyCache',
    }
}

# Try to use Redis if available and configured
REDIS_AVAILABLE = False
try:
    import django_redis
    import redis
    # Only try Redis if REDIS_URL is set and not empty
    if REDIS_URL and REDIS_URL.strip():
        # Test if Redis is accessible with timeout
        try:
            r = redis.from_url(
                REDIS_URL,
                socket_connect_timeout=2,
                socket_timeout=2,
                retry_on_timeout=False
            )
            r.ping()
            # Redis is available, use it with resilient settings
            CACHES = {
                'default': {
                    'BACKEND': 'django_redis.cache.RedisCache',
                    'LOCATION': REDIS_URL,
                    'OPTIONS': {
                        'CLIENT_CLASS': 'django_redis.client.DefaultClient',
                        'SOCKET_CONNECT_TIMEOUT': 2,
                        'SOCKET_TIMEOUT': 2,
                        'CONNECTION_POOL_KWARGS': {
                            'retry_on_timeout': False,
                            'max_connections': 50,
                        },
                        # Ignore connection errors - fallback gracefully
                        'IGNORE_EXCEPTIONS': True,
                    }
                }
            }
            REDIS_AVAILABLE = True
            print("[OK] Redis cache configured successfully")
        except (redis.ConnectionError, redis.TimeoutError, OSError, Exception) as e:
            # Redis not available, use dummy cache (rate limiting will be disabled)
            print(f"[WARNING] Redis not available ({type(e).__name__}), using DummyCache")
            REDIS_AVAILABLE = False
except ImportError:
    # django-redis not installed, use dummy cache
    print("[WARNING] django-redis not installed, using DummyCache")
    REDIS_AVAILABLE = False
except Exception as e:
    # Any other error, use dummy cache
    print(f"[WARNING] Error configuring Redis ({type(e).__name__}), using DummyCache")
    REDIS_AVAILABLE = False

if REDIS_AVAILABLE:
    CHANNEL_LAYERS = {
        'default': {
            'BACKEND': 'channels_redis.core.RedisChannelLayer',
            'CONFIG': {
                'hosts': [channel_redis_host(REDIS_URL)],
            },
        },
    }
else:
    CHANNEL_LAYERS = {
        'default': {
            'BACKEND': 'channels.layers.InMemoryChannelLayer',
        },
    }
    CELERY_TASK_ALWAYS_EAGER = True
    print(
        '[WARNING] Redis not available, using InMemoryChannelLayer for WebSockets '
        'and running Celery tasks in-process'
    )

# Static files
STATIC_URL = '/static/'
STATIC_ROOT = os.path.join(BASE_DIR, 'staticfiles')

MEDIA_URL = '/media/'
MEDIA_ROOT = os.path.join(BASE_DIR, 'media')

# Internationalization
LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True

# Default primary key field type
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'


SLACK_CLIENT_ID = os.environ.get('SLACK_CLIENT_ID', '')
SLACK_CLIENT_SECRET = os.environ.get('SLACK_CLIENT_SECRET', '')
SLACK_SIGNING_SECRET = os.environ.get('SLACK_SIGNING_SECRET', '')

TEAMS_CLIENT_ID = os.environ.get('TEAMS_CLIENT_ID', '')
TEAMS_CLIENT_SECRET = os.environ.get('TEAMS_CLIENT_SECRET', '')
TEAMS_REDIRECT_URI = os.environ.get('TEAMS_REDIRECT_URI', '')
TEAMS_SCOPES = os.environ.get('TEAMS_SCOPES', '')