"""Validate Apify linkedin-post-reactions output before production scale."""

from django.core.management.base import BaseCommand

from apps.pre_event_signals.services.apify_payloads import normalize_linkedin_reaction
from apps.pre_event_signals.services.apify_service import scrape_linkedin_post_engagers


class Command(BaseCommand):
    help = "Validate Apify post-reactions actor output and normalization"

    def add_arguments(self, parser):
        parser.add_argument(
            "post_url",
            help="LinkedIn post URL to scrape (real post recommended)",
        )
        parser.add_argument(
            "--sample",
            type=int,
            default=3,
            help="Number of normalized rows to print",
        )

    def handle(self, *args, **options):
        post_url = options["post_url"]
        sample = options["sample"]

        result = scrape_linkedin_post_engagers(post_url)
        results = result.get("items") or []
        self.stdout.write(f"Raw results: {len(results)}")
        if result.get("compute_units") is not None:
            self.stdout.write(f"Apify compute units: {result['compute_units']}")
        if result.get("error"):
            self.stdout.write(self.style.ERROR(f"Apify error: {result['error']}"))

        normalized = []
        for row in results:
            flat = normalize_linkedin_reaction(row, source_post_url=post_url)
            if flat:
                normalized.append(flat)

        self.stdout.write(f"Normalized rows: {len(normalized)}")
        missing_profile = sum(1 for n in normalized if not n.get("profileUrl"))
        if normalized:
            pct = int(missing_profile / len(normalized) * 100)
            self.stdout.write(
                f"Missing profileUrl: {missing_profile}/{len(normalized)} ({pct}%)"
            )
            if pct > 50:
                self.stdout.write(
                    self.style.WARNING(
                        "Most results lack profile URLs — profile-scraper fallback "
                        "will burn Apify credits quickly at scale."
                    )
                )

        for item in normalized[:sample]:
            self.stdout.write(
                str(
                    {
                        "handle": item.get("handle"),
                        "name": item.get("fullName") or item.get("name"),
                        "profile_url": item.get("profileUrl"),
                        "headline": item.get("headline"),
                    }
                )
            )
