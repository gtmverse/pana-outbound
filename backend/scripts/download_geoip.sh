#!/bin/bash
# Download MaxMind GeoLite2-City into the container image or at container start.
# Requires MAXMIND_ACCOUNT_ID and MAXMIND_LICENSE_KEY (set in Render env vars).

set -euo pipefail

TARGET="${1:-/app/geoip/GeoLite2-City.mmdb}"
ACCOUNT_ID="${MAXMIND_ACCOUNT_ID:-}"
LICENSE_KEY="${MAXMIND_LICENSE_KEY:-}"

if [ -f "$TARGET" ] && [ -s "$TARGET" ]; then
  echo "GeoIP database already present at $TARGET"
  exit 0
fi

if [ -z "$LICENSE_KEY" ] || [ -z "$ACCOUNT_ID" ]; then
  echo "MAXMIND_ACCOUNT_ID / MAXMIND_LICENSE_KEY not set; skipping GeoIP download."
  exit 0
fi

mkdir -p "$(dirname "$TARGET")"
tmpdir="$(mktemp -d)"
trap 'rm -rf "$tmpdir"' EXIT

echo "Downloading GeoLite2-City database..."
curl -sfL -u "${ACCOUNT_ID}:${LICENSE_KEY}" \
  "https://download.maxmind.com/geoip/databases/GeoLite2-City/download?suffix=tar.gz" \
  -o "$tmpdir/GeoLite2-City.tar.gz"

tar -xzf "$tmpdir/GeoLite2-City.tar.gz" -C "$tmpdir"
mmdb="$(find "$tmpdir" -name 'GeoLite2-City.mmdb' | head -1)"
if [ -z "$mmdb" ]; then
  echo "GeoLite2-City.mmdb not found in archive" >&2
  exit 1
fi

mv "$mmdb" "$TARGET"
echo "GeoIP database installed at $TARGET"
