#!/bin/bash
# Start Gunicorn only. Run migrations via Render preDeployCommand (or scripts/migrate.sh locally).

cd /app || exit 1
set -e

GEOIP_TARGET="${GEOIP_DB_PATH:-/app/geoip/GeoLite2-City.mmdb}"
# Idempotent: skip when baked into the image; download on first boot if keys are set.
bash scripts/download_geoip.sh "$GEOIP_TARGET" || true

echo "======================================"
echo "🚀 Starting Gunicorn server"
echo "======================================"
echo "🌐 Listening on: http://0.0.0.0:${PORT:-8000}"
echo ""

# Do not use --preload with Supabase SSL + CONN_MAX_AGE: forked workers inherit
# dead sockets and fail with "SSL connection has been closed unexpectedly".
exec gunicorn \
    --config gunicorn.conf.py \
    --bind 0.0.0.0:${PORT:-8000} \
    --workers 2 \
    --threads 2 \
    --timeout 300 \
    --graceful-timeout 60 \
    --access-logfile - \
    --error-logfile - \
    --log-level info \
    --max-requests 1000 \
    --max-requests-jitter 50 \
    project.wsgi:application
