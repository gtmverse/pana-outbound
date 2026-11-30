#!/bin/bash

# Ensure we are in the backend directory
cd "$(dirname "$0")/.."

echo "🚀 Starting Event Growth Platform Backend..."

# Activate virtualenv if present
if [ -d ".venv" ]; then
    source .venv/bin/activate
elif [ -d "venv" ]; then
    source venv/Scripts/activate
fi

# FORCE SQLite for local development script to avoid conflict with stale Postgres env vars
export DATABASE_URL="sqlite:///db.sqlite3"

# Apply Migrations
echo "📦 Applying database migrations..."
python manage.py migrate

if [ $? -ne 0 ]; then
    echo "❌ Migration failed! Your database might be in an inconsistent state."
    echo "   Try running: ./scripts/reset_db.sh"
    exit 1
fi

# Run Server
echo "🌐 Starting server at http://localhost:8000"
echo "📄 API Docs: http://localhost:8000/api/docs/"
python manage.py runserver
