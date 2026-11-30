#!/usr/bin/env python
"""
Test script for Lead OCR (vision / Textract).

Run from the backend directory:
  cd backend
  python scripts/test_lead_ocr.py --service-only --image ~/Downloads/card.jpg
  python scripts/test_lead_ocr.py --direct --image ~/Downloads/card.jpg
  python scripts/test_lead_ocr.py [--email EMAIL] [--password PASSWORD]
"""
import argparse
import os
import sys

# Add backend to path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "project.settings.local")

import django
django.setup()

import requests
from io import BytesIO
from PIL import Image


def create_test_image(with_text=False):
    """Create a minimal JPEG image (business card placeholder). Optionally add text for OCR."""
    img = Image.new("RGB", (400, 250), color=(255, 255, 255))
    if with_text:
        try:
            from PIL import ImageDraw, ImageFont
            draw = ImageDraw.Draw(img)
            # Use default font
            font = ImageFont.load_default()
            draw.text((20, 20), "John Smith", fill=(0, 0, 0), font=font)
            draw.text((20, 45), "CEO, Acme Inc.", fill=(0, 0, 0), font=font)
            draw.text((20, 70), "john@acme.com", fill=(0, 0, 0), font=font)
            draw.text((20, 95), "+1-555-123-4567", fill=(0, 0, 0), font=font)
            draw.text((20, 120), "www.acme.com", fill=(0, 0, 0), font=font)
        except Exception:
            pass
    buf = BytesIO()
    img.save(buf, format="JPEG", quality=85)
    buf.seek(0)
    return buf.getvalue()


def load_image_bytes(image_path: str | None, *, with_text: bool = False) -> tuple[bytes, str, str]:
    """Return (bytes, mime, filename)."""
    if image_path:
        path = os.path.expanduser(image_path)
        if not os.path.isfile(path):
            raise FileNotFoundError(f"Image file not found: {path}")
        with open(path, "rb") as f:
            img_bytes = f.read()
        ext = os.path.splitext(path)[1].lower() or ".jpg"
        mime = "image/png" if ext == ".png" else "image/jpeg"
        return img_bytes, mime, os.path.basename(path)

    img_bytes = create_test_image(with_text=with_text)
    return img_bytes, "image/jpeg", "test-card.jpg"


def run_service_only(image_path: str | None, *, with_text: bool = False) -> int:
    """Call LeadOcrService directly — no DB or running server required."""
    from apps.leads.services.lead_ocr_service import LeadOcrService

    try:
        img_bytes, mime, fname = load_image_bytes(image_path, with_text=with_text)
    except FileNotFoundError as exc:
        print(exc)
        return 1

    print(f"Running LeadOcrService on {fname} ({len(img_bytes)} bytes)...")
    service = LeadOcrService()
    extracted, confidence, method = service.extract_from_bytes(
        img_bytes,
        content_type=mime,
    )
    print("\n--- Result ---")
    print(f"method: {method}")
    print(f"confidence: {confidence}")
    print(f"extracted: {extracted}")
    print("\n--- Done ---")
    return 0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--email", default=os.getenv("TEST_EMAIL", "karthikps@gridapps.ai"))
    parser.add_argument("--password", default=os.getenv("TEST_PASSWORD", "testpass123"))
    parser.add_argument("--base", default="http://localhost:8000")
    parser.add_argument("--direct", action="store_true", help="Get token from Django (no login)")
    parser.add_argument(
        "--service-only",
        action="store_true",
        help="Run LeadOcrService locally (no API, no DB)",
    )
    parser.add_argument("--with-text", action="store_true", help="Add sample text to image (for OCR extraction test)")
    parser.add_argument("--image", help="Path to business card image file (JPEG/PNG)")
    args = parser.parse_args()

    if args.service_only:
        return run_service_only(args.image, with_text=args.with_text)

    base = args.base.rstrip("/")

    if args.direct:
        # Get token and workspace directly from Django (for testing without password)
        from rest_framework_simplejwt.tokens import RefreshToken
        from apps.users.models import User
        from apps.workspaces.models import WorkspaceMembership
        from apps.events.models import Event
        # Find a user whose workspace has at least one event
        ev = Event.objects.select_related("workspace").first()
        if not ev:
            print("No events in DB.")
            return 1
        workspace_id = str(ev.workspace_id)
        m = (
            WorkspaceMembership.objects.filter(workspace_id=workspace_id, is_active=True)
            .select_related("user", "workspace")
            .first()
        )
        if not m or not m.user:
            print("No user in that workspace.")
            return 1
        user = m.user
        refresh = RefreshToken.for_user(user)
        token = str(refresh.access_token)
        print(f"1. Using direct token for: {user.email}")
        event_id = str(ev.id)
        event_name = ev.name
        print(f"2. Workspace: {m.workspace.name}, Event: {event_name} ({event_id})")
    else:
        # 1. Login
        print("1. Logging in...")
        r = requests.post(f"{base}/api/auth/login/", json={
            "email": args.email,
            "password": args.password,
        })
        if r.status_code != 200:
            print(f"   Login failed: {r.status_code} - {r.text}")
            return 1
        token = r.json().get("access")
        user = r.json().get("user", {})
        print(f"   OK. User: {user.get('name', user.get('email'))}")

        # Get profile for workspace (login doesn't return active_workspace)
        r2 = requests.get(f"{base}/api/v1/users/", headers={"Authorization": f"Bearer {token}"})
        if r2.status_code != 200:
            print(f"   Profile failed: {r2.status_code}")
            return 1
        profile_data = r2.json()
        active = profile_data.get("active_workspace")
        memberships = profile_data.get("memberships", [])
        workspace_id = None
        if active:
            workspace_id = active.get("id")
        elif memberships:
            m = memberships[0]
            w = m.get("workspace")
            workspace_id = w.get("id") if isinstance(w, dict) else w
        if not workspace_id:
            print("   No active workspace or memberships. Create/join a workspace first.")
            return 1

        # 2. Get first event
        print("2. Fetching events...")
        r = requests.get(
            f"{base}/api/v1/{workspace_id}/events/",
            headers={"Authorization": f"Bearer {token}"},
        )
        if r.status_code != 200:
            print(f"   Failed: {r.status_code} - {r.text[:200]}")
            return 1
        data = r.json()
        events = data.get("results", []) if isinstance(data, dict) else (data if isinstance(data, list) else [])
        if not events:
            print("   No events found. Create an event first.")
            return 1
        event = events[0]
        event_id = event.get("id")
        event_name = event.get("name", "Unknown")
        print(f"   Using event: {event_name} ({event_id})")

    # 3. Load image and call OCR
    print("3. Calling Lead OCR endpoint...")
    try:
        img_bytes, mime, fname = load_image_bytes(args.image, with_text=args.with_text)
    except FileNotFoundError as exc:
        print(f"   Error: {exc}")
        return 1
    files = {"image": (fname, img_bytes, mime)}
    headers = {"Authorization": f"Bearer {token}"}

    r = requests.post(
        f"{base}/api/v1/{workspace_id}/leads/events/{event_id}/leads/ocr/",
        headers=headers,
        files=files,
    )

    print(f"\n--- Response ({r.status_code}) ---")
    if r.status_code == 200:
        j = r.json()
        print(f"extracted: {j.get('extracted')}")
        print(f"event_id: {j.get('event_id')}")
        print(f"event_name: {j.get('event_name')}")
        print(f"method: {j.get('method')}")
        print(f"confidence: {j.get('confidence')}")
        print("\n(Note: Blank extracted fields are expected for a white placeholder image.)")
    else:
        print(r.text)
        return 1

    print("\n--- Test passed ---")
    return 0


if __name__ == "__main__":
    sys.exit(main())
