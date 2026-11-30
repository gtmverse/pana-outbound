"""Validate Apify LinkedIn hashtag post search before production scale."""

from django.core.management.base import BaseCommand

from apps.pre_event_signals.services.apify_service import scrape_linkedin_hashtag


class Command(BaseCommand):
    help = "Validate Apify LinkedIn hashtag post search output and normalization"

    def add_arguments(self, parser):
        parser.add_argument(
            "hashtag",
            help="Hashtag to search (with or without #), e.g. techweek",
        )
        parser.add_argument(
            "--sample",
            type=int,
            default=3,
            help="Number of normalized rows to print",
        )

    def handle(self, *args, **options):
        tag = options["hashtag"]
        sample = options["sample"]

        result = scrape_linkedin_hashtag(tag)
        self.stdout.write(f"Keyword: {result.get('keyword')}")
        self.stdout.write(f"Actor: {result.get('actor')}")

        if result.get("error"):
            self.stdout.write(
                self.style.ERROR(f"Apify error: {result['error']} — {result.get('detail')}")
            )
            return

        self.stdout.write(f"Raw results: {result.get('raw_count', 0)}")
        self.stdout.write(f"Normalized rows: {result.get('normalized_count', 0)}")

        items = result.get("items") or []
        missing_handle = sum(1 for item in items if not item.get("handle"))
        if items:
            pct = int(missing_handle / len(items) * 100)
            self.stdout.write(
                f"Missing handle after normalize: {missing_handle}/{len(items)} ({pct}%)"
            )

        for item in items[:sample]:
            self.stdout.write(
                str(
                    {
                        "handle": item.get("handle"),
                        "name": item.get("fullName") or item.get("name"),
                        "profile_url": item.get("profileUrl"),
                        "post_url": item.get("postUrl") or item.get("url"),
                        "text_preview": (item.get("text") or "")[:80],
                        "posted_at": item.get("postedAt"),
                        "engagement": item.get("likesCount"),
                        "has_avatar": bool(item.get("avatarUrl")),
                    }
                )
            )

        if result.get("raw_count", 0) == 0:
            self.stdout.write(
                self.style.WARNING(
                    "Apify returned 0 posts — try a broader hashtag or check APIFY_API_TOKEN."
                )
            )
        elif result.get("normalized_count", 0) == 0:
            self.stdout.write(
                self.style.WARNING(
                    "Posts returned but none normalized — actor output schema may have changed."
                )
            )
