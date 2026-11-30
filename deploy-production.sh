#!/bin/bash
# 🚀 One-command production deployment
# This script handles everything: commit, push, and verification

set -e

echo "======================================"
echo "🚀 Production Deployment Script"
echo "======================================"
echo ""

# Check if we're in the right directory
if [ ! -f "railway.json" ]; then
    echo "❌ Error: Please run this script from the project root directory"
    exit 1
fi

# Check for uncommitted changes
if ! git diff --quiet; then
    echo "⚠️  You have uncommitted changes"
    git status --short
    echo ""
    read -p "Do you want to commit all changes? (y/n): " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        # Make scripts executable
        chmod +x backend/scripts/*.sh 2>/dev/null || true
        
        # Add all changes
        git add backend/scripts/
        git add backend/Dockerfile.production
        git add backend/Procfile
        git add railway.json
        git add PRODUCTION_DEPLOYMENT_GUIDE.md
        git add deploy-production.sh
        
        # Commit with a descriptive message
        read -p "Enter commit message (or press Enter for default): " COMMIT_MSG
        if [ -z "$COMMIT_MSG" ]; then
            COMMIT_MSG="Deploy: Add automatic migrations and production scripts"
        fi
        
        git commit -m "$COMMIT_MSG"
        echo "✅ Changes committed"
    else
        echo "❌ Deployment cancelled"
        exit 1
    fi
fi

# Check current branch
BRANCH=$(git branch --show-current)
echo ""
echo "📍 Current branch: $BRANCH"
read -p "Push to this branch? (y/n): " -n 1 -r
echo
if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo "❌ Deployment cancelled"
    exit 1
fi

# Push to remote
echo ""
echo "⬆️  Pushing to remote..."
git push origin $BRANCH

echo ""
echo "======================================"
echo "✅ Code pushed successfully!"
echo "======================================"
echo ""
echo "📋 Next steps:"
echo ""
echo "1. Go to Railway Dashboard:"
echo "   https://railway.app/"
echo ""
echo "2. Monitor the deployment:"
echo "   • Click on your backend service"
echo "   • Go to 'Deployments' tab"
echo "   • Watch for migration logs"
echo ""
echo "3. Look for this in logs:"
echo "   ✅ All migrations applied successfully!"
echo "   Starting Gunicorn server..."
echo ""
echo "4. After deployment completes, verify:"
echo "   ./backend/scripts/verify_deployment.sh"
echo ""
echo "5. Test event creation:"
echo "   https://events.pana.space"
echo ""
echo "======================================"
echo "🎉 Deployment initiated!"
echo "======================================"
echo ""
echo "⏳ Waiting 10 seconds before opening Railway Dashboard..."
sleep 10

# Try to open Railway dashboard (macOS)
if command -v open &> /dev/null; then
    echo "🌐 Opening Railway Dashboard..."
    open "https://railway.app/"
fi

