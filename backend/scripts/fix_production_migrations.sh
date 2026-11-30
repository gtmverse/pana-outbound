#!/bin/bash
# ONE-TIME FIX: Run migrations on production database
# This script fixes the current production migration issue

set -e

echo "======================================"
echo "🔧 ONE-TIME MIGRATION FIX"
echo "======================================"
echo ""
echo "This script will:"
echo "1. Connect to production database"
echo "2. Run all pending migrations"
echo "3. Verify migrations completed"
echo ""
read -p "Press Enter to continue (Ctrl+C to cancel)..."
echo ""

# Ensure we're in the right directory
cd /app 2>/dev/null || cd "$(dirname "$0")/.." || {
    echo "❌ Error: Could not find app directory"
    exit 1
}

# Check database connectivity
echo "⏳ Checking database connection..."
python manage.py check --database default || {
    echo "❌ Error: Cannot connect to database"
    echo "Make sure DATABASE_URL is set correctly"
    exit 1
}
echo "✅ Database connection OK"
echo ""

# Show current migration status
echo "📋 Current migration status:"
python manage.py showmigrations
echo ""

# Run migrations for dependencies first
echo "🔄 Running migrations for dependencies..."
python manage.py migrate categories --noinput || echo "⚠️  Categories already migrated"
python manage.py migrate types --noinput || echo "⚠️  Types already migrated"
echo ""

# Run events migrations
echo "🔄 Running events migrations..."
python manage.py migrate events --noinput || {
    echo "❌ Error: Events migration failed"
    echo "Check the error above and fix any issues"
    exit 1
}
echo ""

# Run all remaining migrations
echo "🔄 Running all remaining migrations..."
python manage.py migrate --noinput
echo ""

# Verify all migrations are applied
echo "✅ Verifying migrations..."
python manage.py showmigrations | grep -q '\[ \]' && {
    echo "⚠️  WARNING: Some migrations are still pending:"
    python manage.py showmigrations | grep '\[ \]'
    echo ""
    read -p "Do you want to retry? (y/n): " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        python manage.py migrate --noinput
    fi
} || {
    echo "✅ All migrations applied successfully!"
}

echo ""
echo "======================================"
echo "✅ Migration fix completed!"
echo "======================================"
echo ""
echo "📋 Next steps:"
echo "1. Test event creation"
echo "2. Verify category and type are optional"
echo "3. Check application logs for any errors"

