#!/bin/bash

# Start Development Servers
# This script starts backend, frontend, and required services

set -e

echo "🚀 Starting Event Management Platform..."

# Colors
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Check if .env exists
if [ ! -f .env ]; then
    echo -e "${YELLOW}⚠️  .env file not found. Creating from .env.example...${NC}"
    if [ -f .env.example ]; then
        cp .env.example .env
        echo -e "${YELLOW}⚠️  Please update .env with your configuration${NC}"
    fi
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

# Use SQLite for local dev if PostgreSQL not available
export DATABASE_URL=${DATABASE_URL:-"sqlite:///db.sqlite3"}
export REDIS_URL=${REDIS_URL:-"redis://localhost:6379/0"}

# Run migrations
echo "Running migrations..."
python manage.py migrate --run-syncdb || python manage.py migrate

echo -e "${GREEN}✅ Backend setup complete${NC}"

# Start backend server in background
echo -e "${GREEN}🌐 Starting Django server on http://localhost:8000...${NC}"
python manage.py runserver 0.0.0.0:8000 > ../backend.log 2>&1 &
BACKEND_PID=$!
echo "Backend PID: $BACKEND_PID"

# Start Celery worker in background
echo -e "${GREEN}⚙️  Starting Celery worker...${NC}"
celery -A project worker --loglevel=INFO > ../celery.log 2>&1 &
CELERY_PID=$!
echo "Celery PID: $CELERY_PID"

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
echo "   kill $BACKEND_PID $CELERY_PID $FRONTEND_PID"
echo ""
echo "Press Ctrl+C to stop all services"

# Wait for interrupt
trap "echo ''; echo 'Stopping services...'; kill $BACKEND_PID $CELERY_PID $FRONTEND_PID 2>/dev/null; exit" INT TERM

wait

