#!/bin/bash

# Start all services locally (without Docker)
# This script starts PostgreSQL, Redis, Django, Celery, and Next.js

set -e

echo "🚀 Starting Event Management Platform (Local Mode)..."

# Colors
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

# Check if .env exists
if [ ! -f .env ]; then
    echo -e "${YELLOW}⚠️  .env file not found. Creating from template...${NC}"
    cat > .env << 'EOF'
# Django Settings
DJANGO_SECRET_KEY=dev-secret-key-change-in-production
DEBUG=True
ALLOWED_HOSTS=localhost,127.0.0.1,0.0.0.0

# Database (SQLite for local dev)
DATABASE_URL=sqlite:///db.sqlite3

# Redis (optional - rate limiting will be disabled if not available)
REDIS_URL=redis://localhost:6379/0

# Email Configuration
EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend
DEFAULT_FROM_EMAIL=noreply@eventgrowth.com

# Frontend URL
FRONTEND_URL=http://localhost:3000

# Next.js / NextAuth
NEXT_PUBLIC_API_URL=http://localhost:8000/api
NEXTAUTH_URL=http://localhost:3000
NEXTAUTH_SECRET=$(openssl rand -base64 32 2>/dev/null || echo "dev-secret-key-$(date +%s)")

# OAuth (optional)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
EOF
    echo -e "${GREEN}✓ Created .env file${NC}"
fi

# Backend setup
echo -e "${GREEN}📦 Setting up backend...${NC}"
cd backend

# Check if virtual environment exists
if [ ! -d "venv" ]; then
    echo "Creating virtual environment..."
    python3 -m venv venv
fi

# Activate virtual environment
source venv/bin/activate

# Install dependencies
echo "Installing Python dependencies..."
pip install -q -r requirements.txt

# Run migrations (skip checks to avoid django-ratelimit cache warnings)
echo "Running migrations..."
export DATABASE_URL=${DATABASE_URL:-"sqlite:///db.sqlite3"}
export REDIS_URL=${REDIS_URL:-"redis://localhost:6379/0"}
python manage.py makemigrations --skip-checks 2>&1 | grep -v "django_ratelimit" || true
python manage.py migrate --skip-checks 2>&1 | grep -v "django_ratelimit" || true

echo -e "${GREEN}✅ Backend setup complete${NC}"

# Start backend server in background
echo -e "${GREEN}🌐 Starting Django server on http://localhost:8000...${NC}"
python manage.py runserver 0.0.0.0:8000 > ../backend.log 2>&1 &
BACKEND_PID=$!
echo "Backend PID: $BACKEND_PID"

# Start Celery worker in background (if Redis is available)
if command -v redis-cli &> /dev/null && redis-cli ping &> /dev/null; then
    echo -e "${GREEN}⚙️  Starting Celery worker...${NC}"
    celery -A project worker --loglevel=INFO > ../celery.log 2>&1 &
    CELERY_PID=$!
    echo "Celery PID: $CELERY_PID"
else
    echo -e "${YELLOW}⚠️  Redis not available - Celery worker not started${NC}"
    CELERY_PID=""
fi

cd ..

# Frontend setup
echo -e "${GREEN}📦 Setting up frontend...${NC}"
cd frontend

# Install dependencies if needed
if [ ! -d "node_modules" ]; then
    echo "Installing Node dependencies..."
    npm install --legacy-peer-deps
fi

# Start frontend server
echo -e "${GREEN}🌐 Starting Next.js server on http://localhost:3000...${NC}"
npm run dev > ../frontend.log 2>&1 &
FRONTEND_PID=$!
echo "Frontend PID: $FRONTEND_PID"

cd ..

echo ""
echo -e "${GREEN}✅ All services started!${NC}"
echo ""
echo "📍 Services:"
echo "   Backend API:  http://localhost:8000"
echo "   API Docs:     http://localhost:8000/api/docs/"
echo "   Admin:        http://localhost:8000/admin/"
echo "   Frontend:     http://localhost:3000"
echo ""
echo "📝 Logs:"
echo "   Backend:  tail -f backend.log"
echo "   Celery:   tail -f celery.log"
echo "   Frontend: tail -f frontend.log"
echo ""
echo "🛑 To stop all services:"
if [ ! -z "$CELERY_PID" ]; then
    echo "   kill $BACKEND_PID $CELERY_PID $FRONTEND_PID"
else
    echo "   kill $BACKEND_PID $FRONTEND_PID"
fi
echo ""
echo "Press Ctrl+C to stop all services"

# Wait for interrupt
trap "echo ''; echo 'Stopping services...'; kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; [ ! -z \"$CELERY_PID\" ] && kill $CELERY_PID 2>/dev/null; exit" INT TERM

wait

