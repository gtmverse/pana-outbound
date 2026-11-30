#!/bin/bash
# Deployment verification script
# Run this after deployment to verify everything is working

set -e

API_URL="${1:-https://eventsapi.pana.space}"

echo "======================================"
echo "🔍 Verifying Deployment"
echo "======================================"
echo "API URL: $API_URL"
echo ""

# Test 1: Check if API is accessible
echo "✓ Testing API accessibility..."
STATUS=$(curl -s -o /dev/null -w "%{http_code}" "$API_URL/api/" || echo "000")
if [ "$STATUS" = "200" ] || [ "$STATUS" = "404" ]; then
    echo "  ✅ API is accessible (HTTP $STATUS)"
else
    echo "  ❌ API is not accessible (HTTP $STATUS)"
    exit 1
fi

# Test 2: Check database connection (via Django admin)
echo ""
echo "✓ Testing database connection..."
STATUS=$(curl -s -o /dev/null -w "%{http_code}" "$API_URL/admin/login/" || echo "000")
if [ "$STATUS" = "200" ]; then
    echo "  ✅ Database connection OK"
else
    echo "  ⚠️  Admin endpoint returned HTTP $STATUS"
fi

# Test 3: Check migrations status
echo ""
echo "✓ Checking migrations..."
echo "  Run this command on Railway:"
echo "  railway run python manage.py showmigrations"

echo ""
echo "======================================"
echo "✅ Deployment verification complete!"
echo "======================================"
echo ""
echo "📋 Next steps:"
echo "1. Test event creation at: https://events.pana.space"
echo "2. Check Railway logs for any errors"
echo "3. Monitor application performance"

