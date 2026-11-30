#!/bin/bash
# Run migrations, then start Gunicorn. Migration failure exits non-zero so the
# container does not serve API code against an outdated schema (avoids 500s
# like UndefinedColumn for new model fields).

# Change to app directory (ensure we're in the right place)
cd /app || exit 1

set -e

echo "======================================"
echo "🚀 Starting Database Migrations"
echo "======================================"
echo "📁 Current directory: $(pwd)"
echo "🐍 Python version: $(python --version)"
echo "📦 Django version: $(python -c 'import django; print(django.get_version())' 2>/dev/null || echo 'Django not found')"
echo "🔧 PORT environment variable: ${PORT:-8000}"
echo ""

# Fail fast with an actionable message (production settings also require this).
_redis="${REDIS_URL:-}"
_redis="${_redis#"${_redis%%[![:space:]]*}"}"
_redis="${_redis%"${_redis##*[![:space:]]}"}"
# Strip optional wrapping quotes from Railway/dashboard paste.
_redis="${_redis#\"}"
_redis="${_redis%\"}"
_redis="${_redis#\'}"
_redis="${_redis%\'}"
if [ -z "$_redis" ] || [[ "$_redis" == '${{'* ]]; then
  echo "REDIS_URL is missing or still an unexpanded Railway placeholder."
  echo "Production Django will not start without it (Celery + rate limiting)."
  echo "Railway -> API service -> Variables -> set REDIS_URL (rediss:// or redis://)."
  echo "See RAILWAY_ENV_VARS.md"
  exit 1
fi

echo "⏳ Database connection check..."
python manage.py check --database default

echo ""
echo "📋 Current migration status:"
python manage.py showmigrations --plan

echo ""
echo "🔄 Running migrations..."
python manage.py migrate --noinput

echo ""
echo "✅ Verifying no unapplied migrations..."
unapplied=$(python manage.py showmigrations --plan | grep "\[ \]" || true)
if [ -n "$unapplied" ]; then
    echo "❌ Migrations still unapplied:"
    echo "$unapplied"
    exit 1
fi
echo "✅ All migrations applied."

# Collect static files
echo ""
echo "📦 Collecting static files..."
python manage.py collectstatic --noinput --clear || {
    echo "⚠️  Warning: Static files collection failed (non-critical)"
}

# Sync Stripe products/prices from apps/billing/data/stripe-product-catalog.csv.
# Idempotent: unchanged prices are left alone; a changed amount creates a new
# Price and moves the lookup_key to it. Disable with SEED_STRIPE_CATALOG_ON_DEPLOY=false.
if [ "${SEED_STRIPE_CATALOG_ON_DEPLOY:-true}" = "true" ] && [ -n "${STRIPE_SECRET_KEY:-}" ]; then
    echo ""
    echo "💳 Syncing Stripe catalog..."
    python manage.py seed_stripe_catalog || {
        echo "⚠️  Warning: Stripe catalog sync failed (non-critical; server still starts)"
    }
else
    echo ""
    echo "💳 Skipping Stripe catalog sync (disabled or STRIPE_SECRET_KEY not set)"
fi

echo ""
echo "======================================"
echo "✅ Migration script completed!"
echo "🚀 Starting Gunicorn server..."
echo "======================================"
echo "🌐 Server will be available at: http://0.0.0.0:${PORT:-8000}"
echo ""

# Start Gunicorn (use exec to replace shell process)
# This ensures the server runs as PID 1 and receives signals properly
exec gunicorn \
    --bind 0.0.0.0:${PORT:-8000} \
    --workers 2 \
    --threads 2 \
    --timeout 300 \
    --access-logfile - \
    --error-logfile - \
    --log-level info \
    project.wsgi:application
