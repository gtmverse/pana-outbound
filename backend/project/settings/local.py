import os
from .base import *

DEBUG = True
ALLOWED_HOSTS = ['*']

# Root .env often carries production CORS; always allow local frontends in DEBUG.
_LOCAL_CORS_ORIGINS = [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3001',
    'http://localhost:3002',
    'http://127.0.0.1:3002',
]
CORS_ALLOWED_ORIGINS = list(
    dict.fromkeys([*_LOCAL_CORS_ORIGINS, *CORS_ALLOWED_ORIGINS])
)

# Override database if needed - use SQLite for local dev if PostgreSQL not available
if 'DATABASE_URL' not in os.environ or 'sqlite' in os.environ.get('DATABASE_URL', ''):
    # Check if DATABASE_URL is SQLite or if PostgreSQL connection fails
    db_url = os.environ.get('DATABASE_URL', '')
    if 'sqlite' in db_url or not db_url:
        DATABASES = {
            'default': {
                'ENGINE': 'django.db.backends.sqlite3',
                'NAME': os.path.join(BASE_DIR, 'db.sqlite3'),
                 'OPTIONS': {
                'timeout': 30,
        }
            }
        }
    else:
        DATABASES = {
            'default': {
                'ENGINE': 'django.db.backends.postgresql',
                'NAME': env('DB_NAME', default='eventdb'),
                'USER': env('DB_USER', default='postgres'),
                'PASSWORD': env('DB_PASSWORD', default='postgres'),
                'HOST': env('DB_HOST', default='localhost'),
                'PORT': env('DB_PORT', default='5432'),
                'CONN_MAX_AGE': env.int('DB_CONN_MAX_AGE', default=60),
                'CONN_HEALTH_CHECKS': True,
                'DISABLE_SERVER_SIDE_CURSORS': env.bool(
                    'DB_DISABLE_SERVER_SIDE_CURSORS', default=True
                ),
            }
        }

# DATABASE_URL often uses host `db` (Docker Compose). That name resolves only inside the
# network; on the host use localhost when Postgres is published on 5432.
_default_db = DATABASES.get('default', {})
if _default_db.get('ENGINE') == 'django.db.backends.postgresql':
    _explicit = os.environ.get('DJANGO_DATABASE_HOST')
    if _explicit:
        _default_db['HOST'] = _explicit
    elif not os.path.exists('/.dockerenv') and _default_db.get('HOST') == 'db':
        _default_db['HOST'] = 'localhost'

    # Supabase session-mode pooler (port 5432) caps clients (~15). Persistent Django
    # connections (CONN_MAX_AGE>0) plus runserver reload/threads exhaust that pool and
    # surface as EMAXCONNSESSION / "max clients reached". Close after each request locally
    # unless DB_CONN_MAX_AGE is set explicitly.
    _host = str(_default_db.get('HOST') or '')
    _port = str(_default_db.get('PORT') or '')
    _is_supabase_session_pooler = (
        'pooler.supabase.com' in _host and _port in ('5432', '5432.0', '')
    )
    if _is_supabase_session_pooler and 'DB_CONN_MAX_AGE' not in os.environ:
        _default_db['CONN_MAX_AGE'] = 0

# .env often copies production Upstash Redis (rediss://). Celery cannot connect to
# rediss:// without ssl_cert_reqs, and local workers must not share production queues.
_in_docker = os.path.exists('/.dockerenv')
_env_redis = (os.environ.get('REDIS_URL') or '').strip()
_needs_local_redis = (
    not _in_docker
    and (
        _env_redis.startswith('rediss://')
        or _env_redis.startswith('redis://redis:')
        or not _env_redis
    )
)
if _needs_local_redis:
    _local_redis = (os.environ.get('LOCAL_REDIS_URL') or 'redis://localhost:6379/0').strip()
    REDIS_URL = _local_redis
    CELERY_BROKER_URL = _local_redis
    CELERY_RESULT_BACKEND = _local_redis
    try:
        import redis

        redis.from_url(
            _local_redis,
            socket_connect_timeout=2,
            socket_timeout=2,
            retry_on_timeout=False,
        ).ping()
        REDIS_AVAILABLE = True
        CHANNEL_LAYERS = {
            'default': {
                'BACKEND': 'channels_redis.core.RedisChannelLayer',
                'CONFIG': {'hosts': [channel_redis_host(_local_redis)]},
            },
        }
    except Exception as exc:
        REDIS_AVAILABLE = False
        CHANNEL_LAYERS = {
            'default': {
                'BACKEND': 'channels.layers.InMemoryChannelLayer',
            },
        }
        CELERY_TASK_ALWAYS_EAGER = True
        print(
            f'[WARNING] Local Redis not available ({type(exc).__name__}), '
            'using InMemoryChannelLayer and in-process Celery'
        )

# NextAuth stores Django JWTs until they expire. Local `.env` often has both
# JWT_SIGNING_KEY (copied from production) and a different DJANGO_SECRET_KEY,
# so a session issued under one key 401s `/api/users/` after the other wins.
REST_FRAMEWORK = {
    **REST_FRAMEWORK,
    'DEFAULT_AUTHENTICATION_CLASSES': (
        'apps.users.authentication.MultiKeyJWTAuthentication',
        'apps.developers.authentication.WorkspaceAccessTokenAuthentication',
    ),
}
