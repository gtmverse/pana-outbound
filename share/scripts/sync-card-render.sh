#!/usr/bin/env bash
# Copies the business card renderer (BusinessCardPreview + templates + the libs they
# use) from each editor app into share/card-render/, so public cards render exactly
# like the editor. Run after changing card templates in frontend/ or olai-frontend/:
#   bash share/scripts/sync-card-render.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
share="$(dirname "$here")"
repo="$(dirname "$share")"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

rm -rf "$share/card-render"
for pair in "events:frontend" "olai:olai-frontend"; do
  variant="${pair%%:*}"
  app="${pair#*:}"
  python3 "$here/card_render_closure.py" "$repo/$app" components/business-cards/BusinessCardPreview.tsx \
    > "$tmp/$variant.txt"
  python3 "$here/card_render_vendor.py" "$repo/$app" "$tmp/$variant.txt" "$share/card-render/$variant" "$variant"
done

# Templates load art from /public paths (e.g. /card-art/...); copy any that share/public lacks.
for pair in "events:frontend" "olai:olai-frontend"; do
  variant="${pair%%:*}"
  app="${pair#*:}"
  grep -rhoE "[\"'\`(]/[A-Za-z0-9_./-]+\.(png|jpe?g|svg|webp|gif|woff2?|ttf|otf)" "$share/card-render/$variant" \
    | cut -c2- | sort -u | while read -r asset; do
      src="$repo/$app/public$asset"
      dest="$share/public$asset"
      if [ -f "$src" ] && [ ! -f "$dest" ]; then
        mkdir -p "$(dirname "$dest")"
        cp "$src" "$dest"
        echo "asset $asset"
      fi
    done
done
