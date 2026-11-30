"""Tests for signal intelligence analysis."""

from django.test import TestCase

from apps.pre_event_signals.services.post_text import normalize_post_text
from apps.pre_event_signals.services.signal_intelligence import (
    analyze_signal_intelligence,
    detect_roles,
    extract_tagged_people,
    merge_posts,
)


class SignalIntelligenceTests(TestCase):
    def test_detect_roles_attending_and_booth(self):
        roles = detect_roles("See you at #SaaStr — visit our booth 42!")
        self.assertIn("attending", roles)
        self.assertIn("booth", roles)

    def test_detect_roles_speaking(self):
        roles = detect_roles("Excited to be speaking at the keynote panel")
        self.assertIn("speaking", roles)

    def test_extract_tagged_people(self):
        tagged = extract_tagged_people(
            "Great chat with @Jane Smith and @Bob Lee about the event"
        )
        names = [t["name"] for t in tagged]
        self.assertIn("Jane Smith", names)
        self.assertIn("Bob Lee", names)

    def test_merge_posts_dedupes_by_url(self):
        existing = [
            {
                "post_url": "https://linkedin.com/posts/a",
                "post_content": "one",
                "engagement_count": 1,
            }
        ]
        merged = merge_posts(
            existing,
            {
                "post_url": "https://linkedin.com/posts/a",
                "post_content": "dup",
                "engagement_count": 2,
            },
        )
        self.assertEqual(len(merged), 1)

    def test_normalize_post_text_dict_payload(self):
        text = normalize_post_text({"text": "See you at #SaaStr"})
        self.assertEqual(text, "See you at #SaaStr")

    def test_analyze_signal_intelligence_populates_fields(self):
        class StubSignal:
            author_kind = "person"
            social_profile_url = "https://www.linkedin.com/in/jane"
            post_url = "https://linkedin.com/posts/a"
            post_content = "See you at the conference!"
            signal_date = None
            engagement_count = 30
            signal_type = "hashtag_post"
            signal_score = 65
            icp_score = 72
            intelligence_data = {
                "posts": [
                    {
                        "post_url": "https://linkedin.com/posts/a",
                        "post_content": "See you at the conference!",
                        "engagement_count": 30,
                        "signal_type": "hashtag_post",
                    }
                ]
            }

        result = analyze_signal_intelligence(StubSignal())
        self.assertEqual(result["post_count"], 1)
        self.assertIn("attending", result["role_labels"])
        self.assertIn("band", result["attend_likelihood"])
