"""Tests for Apify reaction payload normalization."""

from django.test import TestCase

from apps.pre_event_signals.services.apify_payloads import (
    is_linkedin_company_profile_url,
    is_linkedin_person_profile_url,
    normalize_linkedin_post,
    normalize_linkedin_reaction,
    should_skip_linkedin_company_author,
)


class ApifyPayloadTests(TestCase):
    def test_normalize_nested_reactor(self):
        raw = {
            "reaction_type": "LIKE",
            "reactor": {
                "name": "Jane Smith",
                "headline": "VP Sales @ Acme",
                "profile_url": "https://www.linkedin.com/in/janesmith",
            },
            "_metadata": {"post_url": "https://www.linkedin.com/posts/abc"},
        }
        flat = normalize_linkedin_reaction(raw)
        self.assertEqual(flat["fullName"], "Jane Smith")
        self.assertEqual(flat["profileUrl"], "https://www.linkedin.com/in/janesmith")
        self.assertEqual(flat["_source_post_url"], "https://www.linkedin.com/posts/abc")
        self.assertEqual(flat["handle"], "janesmith")

    def test_skips_summary_rows(self):
        self.assertIsNone(normalize_linkedin_reaction({"type": "summary"}))

    def test_normalize_apimaestro_style_post(self):
        raw = {
            "text": "Excited for #techweek!",
            "author": {
                "name": "Jane Smith",
                "headline": "Founder @ Startup",
                "profile_url": "https://www.linkedin.com/in/janesmith",
            },
            "post_url": "https://www.linkedin.com/posts/janesmith-123",
            "posted_at": "2025-05-01T12:00:00Z",
            "likes": 42,
        }
        flat = normalize_linkedin_post(raw)
        self.assertEqual(flat["handle"], "janesmith")
        self.assertEqual(flat["fullName"], "Jane Smith")
        self.assertEqual(flat["likesCount"], 42)

    def test_skips_post_without_author(self):
        self.assertIsNone(normalize_linkedin_post({"text": "orphan post"}))

    def test_detects_company_profile_urls(self):
        self.assertTrue(
            is_linkedin_company_profile_url(
                "https://www.linkedin.com/company/lockene-ai/"
            )
        )
        self.assertTrue(
            is_linkedin_person_profile_url(
                "https://www.linkedin.com/in/janesmith"
            )
        )
        self.assertFalse(
            is_linkedin_person_profile_url(
                "https://www.linkedin.com/company/acme-corp"
            )
        )

    def test_keeps_company_hashtag_posts(self):
        raw = {
            "text": "We are attending SaaStr!",
            "author": {
                "name": "Lockene AI",
                "profile_url": "https://www.linkedin.com/company/lockene-ai",
            },
            "post_url": "https://www.linkedin.com/posts/lockene-ai-123",
        }
        flat = normalize_linkedin_post(raw)
        self.assertIsNotNone(flat)
        self.assertEqual(flat["handle"], "lockene-ai")
        self.assertTrue(
            should_skip_linkedin_company_author(
                "https://www.linkedin.com/company/lockene-ai",
                {"type": "company"},
            )
        )

    def test_skips_company_reactors(self):
        raw = {
            "reaction_type": "LIKE",
            "reactor": {
                "name": "Acme Corp",
                "profile_url": "https://www.linkedin.com/company/acme-corp",
            },
        }
        self.assertIsNone(normalize_linkedin_reaction(raw))


class ApimaestroPostShapeTests(TestCase):
    """Current apimaestro/linkedin-posts-search-scraper-no-cookies item shape (Nov 2026)."""

    RAW = {
        "activity_id": "7531624281504374785",
        "post_url": "https://www.linkedin.com/posts/jane-doe_techweek-activity-1",
        "text": "Heading to #TechWeek next month.",
        "author": {
            "name": "Jane Doe",
            "headline": "VP Operations at Acme",
            "profile_url": "https://www.linkedin.com/in/jane-doe",
            "image_url": "https://media.licdn.com/dms/image/jane.jpg",
        },
        "stats": {"total_reactions": 19, "comments": 1, "shares": 2, "reactions": [{"type": "LIKE", "count": 19}]},
        "posted_at": {"display_text": "4h", "date": "2026-11-26 08:45:59", "timestamp": 1795679159523},
        "content": {"type": "video", "url": "https://dms.licdn.com/x"},
    }

    def test_posted_at_dict_becomes_parseable_iso_date(self):
        from apps.pre_event_signals.services.signal_processor import _parse_signal_date

        row = normalize_linkedin_post(self.RAW)
        parsed = _parse_signal_date(row["postedAt"])
        self.assertEqual(parsed.isoformat()[:10], "2026-11-26")
        self.assertEqual(int(parsed.timestamp() * 1000), 1795679159523)

    def test_posted_at_dict_without_timestamp_uses_date(self):
        raw = {**self.RAW, "posted_at": {"display_text": "1d", "date": "2026-11-25 12:13:37"}}
        self.assertEqual(normalize_linkedin_post(raw)["postedAt"], "2026-11-25 12:13:37")

    def test_engagement_sums_reactions_comments_and_shares(self):
        row = normalize_linkedin_post(self.RAW)
        self.assertEqual(row["likesCount"], 22)

    def test_avatar_comes_from_author_image_url(self):
        row = normalize_linkedin_post(self.RAW)
        self.assertEqual(row["avatarUrl"], "https://media.licdn.com/dms/image/jane.jpg")

    def test_core_fields(self):
        row = normalize_linkedin_post(self.RAW)
        self.assertEqual(row["fullName"], "Jane Doe")
        self.assertEqual(row["handle"], "jane-doe")
        self.assertEqual(row["text"], "Heading to #TechWeek next month.")
