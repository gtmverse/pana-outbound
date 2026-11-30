"""
Test business card image generation (render + optional S3 upload).

Usage:
  # Render with default sample data, save to file
  python manage.py test_business_card_render

  # Render with custom data from JSON file
  python manage.py test_business_card_render --data sample.json

  # Also upload to S3 (requires AWS credentials)
  python manage.py test_business_card_render --upload

  # Specify layout
  python manage.py test_business_card_render --layout template-17
"""

import json
import os
import uuid
from django.core.management.base import BaseCommand


# Default sample data (mobile-style payload)
SAMPLE_DATA = {
    "full_name": "John Doe",
    "designation": "Product Manager",   
    "company_name": "Acme Inc",
    "work_email": "john.doe@acme.com",
    "phone_country_code": "+1",
    "phone_number": "5551234567",
    "website": "https://acme.com",
    "address": "123 Main St, San Francisco, CA",
    "social_links": [
        {"type": "linkedin", "url": "https://linkedin.com/in/johndoe"},
    ],
}


class Command(BaseCommand):
    help = "Test business card render and optional S3 upload"

    def add_arguments(self, parser):
        parser.add_argument(
            "--data",
            type=str,
            help="Path to JSON file with card data (keys: full_name, designation, etc.)",
        )
        parser.add_argument(
            "--layout",
            type=str,
            default="template-13",
            help="Layout ID: template-13 .. template-18",
        )
        parser.add_argument(
            "--output",
            type=str,
            default="test_business_card.png",
            help="Output file path for rendered PNG",
        )
        parser.add_argument(
            "--upload",
            action="store_true",
            help="Upload to S3 and print URL (requires AWS credentials)",
        )

    def handle(self, *args, **options):
        data_path = options["data"]
        layout_id = options["layout"]
        output_path = options["output"]
        do_upload = options["upload"]

        if data_path:
            with open(data_path, "r", encoding="utf-8") as f:
                card_data = json.load(f)
            self.stdout.write(f"Loaded data from {data_path}")
        else:
            card_data = SAMPLE_DATA.copy()
            self.stdout.write("Using default sample data")

        card_id = str(uuid.uuid4())
        app_domain = os.getenv("APP_DOMAIN", "https://yourapp.com")

        from apps.users.services.business_card_playwright_renderer import render_business_card_playwright

        self.stdout.write(f"Rendering layout={layout_id}, card_id={card_id} (Playwright)...")
        png_bytes = render_business_card_playwright(
            card_data=card_data,
            qr_value=f"{app_domain.rstrip('/')}/bc/{card_id}",
            layout_id=layout_id,
            colors=None,
            banner_image_url=None,
            scale=2,
        )

        with open(output_path, "wb") as f:
            f.write(png_bytes)
        self.stdout.write(self.style.SUCCESS(f"Saved: {output_path} ({len(png_bytes)} bytes)"))

        if do_upload:
            try:
                from apps.users.services.business_card_image_service import (
                    business_card_image_service,
                )

                url = business_card_image_service.generate_image_from_template(
                    card_data=card_data,
                    card_id=card_id,
                    layout_id=layout_id,
                    colors=None,
                    banner_image_url=None,
                    app_domain=app_domain,
                )
                self.stdout.write(self.style.SUCCESS(f"Uploaded to S3: {url}"))
            except Exception as e:
                self.stdout.write(self.style.ERROR(f"S3 upload failed: {e}"))
