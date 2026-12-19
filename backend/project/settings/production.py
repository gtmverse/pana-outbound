"""
Production settings for Event Management Platform
"""
from django.core.exceptions import ImproperlyConfigured
from .base import *
from .base import _usable_env_secret, fernet_key_problem
import os

# Required secrets — fail fast at startup if missing
_default_secret = 'replace-me-in-production'
_secret_key = (env('DJANGO_SECRET_KEY', default='') or '').strip()
if not _secret_key or _secret_key == _default_secret:
    raise ImproperlyConfigured(
        'DJANGO_SECRET_KEY must be set to a strong random value in production. '
        'Do not use the default placeholder.'
    )
SECRET_KEY = _secret_key

_fernet_key = _usable_env_secret(env('FERNET_KEY', default=''))
if not _fernet_key:
    raise ImproperlyConfigured(
        'FERNET_KEY must be set in production. '
        'Generate: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"'
    )
_fernet_problem = fernet_key_problem(_fernet_key)
if _fernet_problem:
    # Fail at startup, not later when a task first decrypts a mailbox: a bad key
    # here otherwise surfaces as unrelated-looking job failures.
    raise ImproperlyConfigured(
        f'FERNET_KEY is invalid: {_fernet_problem}. Every service (API, worker, beat) must use '
        'the same key the API service encrypts with; on Railway, set it as a reference to the '
        "API service's FERNET_KEY rather than pasting a value."
    )
FERNET_KEY = _fernet_key
# Keep previous key(s) temporarily when rotating so existing encrypted blobs still decrypt.
FERNET_KEY_PREVIOUS = ','.join(
    k for k in (_usable_env_secret(part) for part in (env('FERNET_KEY_PREVIOUS', default='') or '').split(',')) if k
)

_redis_url = (env('REDIS_URL', default='') or '').strip().strip('"').strip("'")
if not _redis_url or _redis_url.startswith('${{'):
    raise ImproperlyConfigured(
        'REDIS_URL must be set in production — rate limiting and Celery require Redis. '
        'On Railway: Variables → REDIS_URL = your Upstash/Railway Redis URL '
        '(rediss://… or redis://…). See RAILWAY_ENV_VARS.md. '
        'Unexpanded placeholders like ${{shared.REDIS_URL}} count as missing.'
    )
REDIS_URL = _redis_url

# Outbound campaign mail (Celery workers send sequences) needs absolute API + app URLs.
if not (API_BASE_URL or '').strip():
    raise ImproperlyConfigured(
        'API_BASE_URL must be set in production (e.g. https://api.example.com). '
        'Email unsubscribe and tracking links are broken without it.'
    )
_frontend_origin = (FRONTEND_URL or APP_DOMAIN or '').strip().rstrip('/')
if not _frontend_origin or 'localhost' in _frontend_origin:
    raise ImproperlyConfigured(
        'APP_DOMAIN or FRONTEND_URL must be set to the public frontend origin in production '
        '(e.g. https://app.example.com). Merge tags like {lead_url} use this value.'
    )
CELERY_BROKER_URL = REDIS_URL
CELERY_RESULT_BACKEND = REDIS_URL
# Never run tasks in-process in staging/production — web and worker share Redis.
CELERY_TASK_ALWAYS_EAGER = False

# Upstash / managed Redis use rediss:// (TLS). Kombu needs explicit SSL opts;
# django-redis accepts rediss:// without this, which is why cache can work while
# Celery workers fail to consume.
if REDIS_URL.startswith('rediss://'):
    import ssl

    _celery_ssl = {'ssl_cert_reqs': ssl.CERT_REQUIRED}
    CELERY_BROKER_USE_SSL = _celery_ssl
    CELERY_REDIS_BACKEND_USE_SSL = _celery_ssl

# Security settings
DEBUG = False
SECURE_SSL_REDIRECT = env.bool('SECURE_SSL_REDIRECT', default=True)
# Railway (and similar) healthchecks hit the container over plain HTTP without
# X-Forwarded-Proto. A 301 from SECURE_SSL_REDIRECT fails the check even when
# Gunicorn is healthy — exempt probe paths only.
SECURE_REDIRECT_EXEMPT = [r'^health/', r'^healthz/']
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True   
CSRF_TRUSTED_ORIGINS = [
    'https://mathiverse.gridapps.in',
    'https://api.mathiverse.gridapps.in',
] + [
    origin.rstrip('/')
    for origin in env.list('CSRF_TRUSTED_ORIGINS_EXTRA', default=[])
    if origin.strip()
]
SECURE_HSTS_SECONDS = 31536000  # 1 year
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = env.bool('HSTS_PRELOAD', default=True)
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_BROWSER_XSS_FILTER = False
SECURE_REFERRER_POLICY = 'strict-origin-when-cross-origin'
X_FRAME_OPTIONS = 'DENY'

# Allowed hosts - set via environment variable.
# Railway healthchecks send Host: healthcheck.railway.app (not your public domain).
# Django treats a leading-dot entry as a wildcard host suffix (.railway.app → *.railway.app).
ALLOWED_HOSTS = env.list('ALLOWED_HOSTS', default=[])
for _host in (
    'healthcheck.railway.app',
    '.railway.app',
    '.up.railway.app',
):
    if _host not in ALLOWED_HOSTS:
        ALLOWED_HOSTS.append(_host)

# Database - Supabase PostgreSQL
# Format: postgresql://user:password@host:port/database
DATABASES = {
    'default': env.db('DATABASE_URL')
}
_db = DATABASES['default']
if _db.get('ENGINE') == 'django.db.backends.postgresql':
    # Keep short-lived; Supabase / PgBouncer closes idle SSL sessions.
    _db['CONN_MAX_AGE'] = env.int('DB_CONN_MAX_AGE', default=60)
    _db['CONN_HEALTH_CHECKS'] = True
    # Server-side cursors break behind PgBouncer / Supabase pooler (InvalidCursorName).
    _db['DISABLE_SERVER_SIDE_CURSORS'] = env.bool(
        'DB_DISABLE_SERVER_SIDE_CURSORS', default=True
    )
    _opts = dict(_db.get('OPTIONS') or {})
    _opts.setdefault('sslmode', env('DB_SSLMODE', default='require'))
    # TCP keepalives so idle pooled SSL links are detected before the next query.
    _opts.setdefault('keepalives', 1)
    _opts.setdefault('keepalives_idle', 30)
    _opts.setdefault('keepalives_interval', 10)
    _opts.setdefault('keepalives_count', 5)
    _db['OPTIONS'] = _opts

# Redis - for Celery and caching (REDIS_URL validated above)
if REDIS_URL:
    CELERY_BROKER_URL = REDIS_URL
    CELERY_RESULT_BACKEND = REDIS_URL
else:
    CELERY_TASK_ALWAYS_EAGER = True
    CELERY_TASK_EAGER_PROPAGATES = True

# Static files - use WhiteNoise for production
INSTALLED_APPS += ['whitenoise.runserver_nostatic']
MIDDLEWARE.insert(1, 'whitenoise.middleware.WhiteNoiseMiddleware')

STATIC_URL = '/static/'
STATIC_ROOT = os.path.join(BASE_DIR, 'staticfiles')
# Django 5.1 removed STATICFILES_STORAGE; STORAGES replaces it.
STORAGES = {
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'whitenoise.storage.CompressedManifestStaticFilesStorage'},
}

# Media files (if needed)
MEDIA_URL = '/media/'
MEDIA_ROOT = os.path.join(BASE_DIR, 'media')

# CORS settings - allow your frontend domain (HTTPS origins only in production)
CORS_ALLOWED_ORIGINS = [
    origin.rstrip("/")
    for origin in env.list(
        "CORS_ALLOWED_ORIGINS",
        default=[
            "https://pana.space",
            "https://www.pana.space",
        ],
    )
    if origin.strip().startswith("https://")
]
for _marketing_origin in (
    "https://pana.space",
    "https://www.pana.space",
):
    if _marketing_origin not in CORS_ALLOWED_ORIGINS:
        CORS_ALLOWED_ORIGINS.append(_marketing_origin)

# CORS Configuration - Keep it simple like before
CORS_ALLOW_CREDENTIALS = True

# Email backend - use SMTP in production
EMAIL_BACKEND = 'django.core.mail.backends.smtp.EmailBackend'
EMAIL_HOST = env('EMAIL_HOST', default='smtp.gmail.com')
EMAIL_PORT = env.int('EMAIL_PORT', default=587)
EMAIL_USE_TLS = env.bool('EMAIL_USE_TLS', default=True)
EMAIL_HOST_USER = env('EMAIL_HOST_USER', default='')
EMAIL_HOST_PASSWORD = env('EMAIL_HOST_PASSWORD', default='')
DEFAULT_FROM_EMAIL = env('DEFAULT_FROM_EMAIL', default='noreply@example.com')

# Keep Django LOGGING handlers on Celery worker/beat (API + worker share this file).
CELERY_WORKER_HIJACK_ROOT_LOGGER = False

AXIOM_TOKEN = (env('AXIOM_TOKEN', default='') or '').strip()
AXIOM_DATASET = (env('AXIOM_DATASET', default='') or '').strip()

# Logging
LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {
        'verbose': {
            'format': '{levelname} {asctime} {module} {message}',
            'style': '{',
        },
    },
    'handlers': {
        'console': {
            'class': 'logging.StreamHandler',
            'formatter': 'verbose',
        },
    },
    'root': {
        'handlers': ['console'],
        'level': 'INFO',
    },
    'loggers': {
        'django': {
            'handlers': ['console'],
            'level': env('DJANGO_LOG_LEVEL', default='INFO'),
            'propagate': False,
        },
        'celery': {
            'handlers': ['console'],
            'level': 'INFO',
            'propagate': False,
        },
    },
}

# Optional: ship INFO+ logs to Axiom. Missing/invalid config is a no-op.
if AXIOM_TOKEN and AXIOM_DATASET:
    LOGGING['handlers']['axiom'] = {
        'class': 'project.axiom_logging.SafeAxiomHandler',
        'level': 'INFO',
    }
    LOGGING['root']['handlers'].append('axiom')
    LOGGING['loggers']['django']['handlers'].append('axiom')
    LOGGING['loggers']['celery']['handlers'].append('axiom')

