#!/bin/bash

# Ensure we are in the backend directory
cd "$(dirname "$0")/.."

echo "🗑️  Resetting Local Database..."

# Activate virtualenv
if [ -d ".venv" ]; then
    source .venv/bin/activate
fi

# Delete SQLite DB
if [ -f "db.sqlite3" ]; then
    rm db.sqlite3
    echo "   Deleted db.sqlite3"
fi

# Delete Migrations (Except __init__.py)
echo "   Cleaning migration files..."
find apps -path "*/migrations/*.py" -not -name "__init__.py" -delete

# Force SQLite env
export DATABASE_URL="sqlite:///db.sqlite3"

echo "📦 Re-creating migrations..."
python manage.py makemigrations users workspaces events leads integrations

echo "📦 Applying migrations..."
python manage.py migrate

echo "✅ Database reset complete! You can now run ./scripts/run_dev.sh"
