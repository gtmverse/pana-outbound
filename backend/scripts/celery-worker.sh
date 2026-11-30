#!/bin/bash
# Celery worker for Railway / Render background service.
# Use the same Docker image and env vars as the web (API) service.

set -e
cd /app || exit 1

# Railway/Celery must not fall back to project.settings.local (eager tasks).
if [ -z "${DJANGO_SETTINGS_MODULE:-}" ]; then
  export DJANGO_SETTINGS_MODULE=project.settings.production
  echo "DJANGO_SETTINGS_MODULE unset; defaulting to project.settings.production"
fi

# Fail fast with an actionable message (production.py also checks these).
_missing=()
[ -z "${DJANGO_SECRET_KEY:-}" ] || [ "${DJANGO_SECRET_KEY}" = "replace-me-in-production" ] && _missing+=("DJANGO_SECRET_KEY")
[ -z "${FERNET_KEY:-}" ] && _missing+=("FERNET_KEY")
[ -z "${REDIS_URL:-}" ] && _missing+=("REDIS_URL")
[ -z "${DATABASE_URL:-}" ] && _missing+=("DATABASE_URL")
if [ "${#_missing[@]}" -gt 0 ]; then
  echo "ERROR: Celery worker is missing required env vars: ${_missing[*]}" >&2
  echo "Copy these from the API service (Railway → Variables → Shared Variables / Reference)." >&2
  exit 1
fi

echo "Starting Celery worker..."
exec celery -A project worker --loglevel=INFO --concurrency=2
