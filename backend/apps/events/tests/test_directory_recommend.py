from datetime import date, timedelta
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import MagicMock

from apps.events.services.directory_recommend import (
    _serialize_directory_entry,
    detect_prompt_regions,
    entry_matches_topic_tokens,
    get_entry_region,
    prompt_search_tokens,
    prompt_topic_tokens,
    score_entry_for_icp,
    score_entry_for_prompt,
)


class DirectoryRecommendScoreTests(TestCase):
    def test_industry_match_boosts_score(self):
        entry = SimpleNamespace(
            name="SaaS Summit",
            industry="saas",
            location="boston",
            audience_segment="enterprise-500",
            start_date=date.today() + timedelta(days=30),
            payload={},
        )
        icp = SimpleNamespace(
            primary_industry="SaaS",
            target_industry_verticals=["marketing"],
            preferred_event_categories=[],
            preferred_regions=["north_america"],
            company_size_range={"label": "Enterprise"},
        )
        score = score_entry_for_icp(entry, icp)
        self.assertGreaterEqual(score, 50)

    def test_no_icp_still_scores_base(self):
        entry = SimpleNamespace(
            name="Random Event",
            industry="",
            location="",
            audience_segment="",
            start_date=None,
            payload={},
        )
        self.assertEqual(score_entry_for_icp(entry, None), 10)


class DirectoryPromptSearchTests(TestCase):
    def test_prompt_tokens_drop_stopwords(self):
        self.assertEqual(
            prompt_search_tokens("SaaS conferences in Europe under $20k"),
            ["saas", "europe", "20k"],
        )

    def test_prompt_tokens_keep_cyber_security(self):
        self.assertEqual(
            prompt_search_tokens("cyber security"),
            ["cyber", "security"],
        )

    def test_prompt_score_matches_compound_industry(self):
        entry = SimpleNamespace(
            name="InfoSec World",
            slug="infosec-world",
            location="orlando",
            industry="cybersecurity",
            format="in-person",
            audience_segment="enterprise-500",
            price_bracket="",
            organiser_name="",
            short_description="Security leaders summit",
            meta_title="",
            meta_description="",
            payload={},
        )
        score = score_entry_for_prompt(entry, ["cyber", "security"])
        self.assertGreaterEqual(score, 18)

    def test_unrelated_entry_scores_low(self):
        entry = SimpleNamespace(
            name="Retail Expo",
            slug="retail-expo",
            location="sydney",
            industry="retail",
            format="in-person",
            audience_segment="mixed",
            price_bracket="",
            organiser_name="",
            short_description="Online retail",
            meta_title="",
            meta_description="",
            payload={},
        )
        self.assertEqual(score_entry_for_prompt(entry, ["cyber", "security"]), 0)

    def test_detect_prompt_regions(self):
        self.assertIn("europe", detect_prompt_regions("SaaS events in Europe"))
        self.assertIn("north_america", detect_prompt_regions("Tech conferences in Boston"))
        # Natural English prompts with pronoun 'us' should not trigger North America filtering
        self.assertEqual(detect_prompt_regions("Show top AI events for us"), [])
        self.assertEqual(detect_prompt_regions("Find cybersecurity conferences near us"), [])
        # Actual US country references should trigger north_america
        self.assertIn("north_america", detect_prompt_regions("SaaS events in US"))
        self.assertIn("north_america", detect_prompt_regions("Tech conferences in USA"))
        self.assertIn(
            "north_america",
            detect_prompt_regions("upcoming ai and saas events in america"),
        )
        # "latin america" must not count as north_america via bare "america"
        self.assertNotIn(
            "north_america",
            detect_prompt_regions("saas events in latin america"),
        )

    def test_get_entry_region_reads_payload_venue(self):
        entry = SimpleNamespace(
            location="",
            city="",
            country="",
            region="",
            payload={
                "venue": {
                    "city": "San Francisco",
                    "country": "USA",
                    "region": "north_america",
                }
            },
        )
        self.assertEqual(get_entry_region(entry), "north_america")

    def test_conflicting_region_scores_zero(self):
        us_entry = SimpleNamespace(
            name="SaaStr Annual",
            slug="saastr-annual",
            location="San Francisco, CA, USA",
            region="north_america",
            industry="saas",
            format="in-person",
            audience_segment="",
            price_bracket="",
            organiser_name="",
            short_description="Top SaaS conference serving Europe and US",
            meta_title="",
            meta_description="",
            payload={},
        )
        score = score_entry_for_prompt(
            us_entry,
            ["saas", "europe"],
            prompt="SaaS events in Europe",
        )
        self.assertEqual(score, 0)

    def test_saas_prompt_topics_ignore_unrelated_industries(self):
        self.assertEqual(prompt_topic_tokens("saas events"), ["saas"])
        saas = SimpleNamespace(
            name="SaaStr Annual",
            slug="saastr-annual",
            location="San Francisco",
            industry="saas",
            format="in-person",
            audience_segment="",
            price_bracket="",
            organiser_name="",
            short_description="B2B SaaS conference",
            meta_title="",
            meta_description="",
            payload={},
        )
        retail = SimpleNamespace(
            name="Retail Expo",
            slug="retail-expo",
            location="Las Vegas",
            industry="retail",
            format="in-person",
            audience_segment="",
            price_bracket="",
            organiser_name="",
            short_description="Store merchandising show",
            meta_title="",
            meta_description="",
            payload={},
        )
        synonym = SimpleNamespace(
            name="Cloud Buyer Forum",
            slug="cloud-buyer-forum",
            location="Austin",
            industry="software as a service",
            format="in-person",
            audience_segment="",
            price_bracket="",
            organiser_name="",
            short_description="",
            meta_title="",
            meta_description="",
            payload={},
        )
        self.assertTrue(entry_matches_topic_tokens(saas, ["saas"]))
        self.assertFalse(entry_matches_topic_tokens(retail, ["saas"]))
        self.assertTrue(entry_matches_topic_tokens(synonym, ["saas"]))
        # Multi-vertical prompts match either industry (not both required).
        self.assertTrue(entry_matches_topic_tokens(saas, ["ai", "saas"]))
        self.assertTrue(entry_matches_topic_tokens(retail, ["ai", "saas"]) is False)

    def test_keeps_hr_short_token(self):
        tokens = prompt_search_tokens(
            "find b2b hr and hr technology in india, southeast asia and europe"
        )
        self.assertIn("hr", tokens)
        self.assertIn("technology", tokens)
        self.assertIn("india", tokens)
        topics = prompt_topic_tokens(
            "find b2b hr and hr technology in india, southeast asia and europe",
            tokens,
        )
        # b2b + generic technology are soft when HR is present; locations excluded.
        self.assertEqual(topics, ["hr"])
        self.assertIn("asia", detect_prompt_regions(
            "find b2b hr and hr technology in india, southeast asia and europe"
        ))
        self.assertIn("europe", detect_prompt_regions(
            "find b2b hr and hr technology in india, southeast asia and europe"
        ))

    def test_hr_topic_matches_hr_tech_not_martech(self):
        hr = SimpleNamespace(
            name="TechHR India 2026",
            slug="techhr-india",
            location="Bengaluru, India",
            industry="hrtech",
            format="in-person",
            audience_segment="",
            price_bracket="",
            organiser_name="",
            short_description="HR technology conference",
            meta_title="",
            meta_description="",
            payload={},
        )
        martech = SimpleNamespace(
            name="The MarTech Summit Bangkok 2026",
            slug="martech-bangkok",
            location="Bangkok, Thailand",
            industry="martech",
            format="in-person",
            audience_segment="",
            price_bracket="",
            organiser_name="",
            short_description="B2B marketing technology summit in Southeast Asia",
            meta_title="",
            meta_description="",
            payload={},
        )
        mega = SimpleNamespace(
            name="Tech Show Madrid 2026",
            slug="tech-show-madrid-2026",
            location="Madrid, Spain",
            industry="saas",
            format="in-person",
            audience_segment="",
            price_bracket="",
            organiser_name="",
            short_description=(
                "Spain's largest enterprise technology event across AI, cloud, "
                "cybersecurity, eCommerce, digital marketing, and HR technology."
            ),
            meta_title="",
            meta_description="",
            payload={},
        )
        unleash = SimpleNamespace(
            name="UNLEASH World 2026",
            slug="unleash-world-2026",
            location="Paris, France",
            industry="hr-tech-and-future-of-work",
            format="in-person",
            audience_segment="",
            price_bracket="",
            organiser_name="",
            short_description="HR and Future of Work conference",
            meta_title="",
            meta_description="",
            payload={},
        )
        topics = ["hr"]
        self.assertTrue(entry_matches_topic_tokens(hr, topics))
        self.assertFalse(entry_matches_topic_tokens(martech, topics))
        self.assertFalse(entry_matches_topic_tokens(mega, topics))
        self.assertTrue(entry_matches_topic_tokens(unleash, topics))



class DirectorySerializeFieldsTests(TestCase):
    def test_exposes_new_directory_marketing_fields(self):
        entry = MagicMock()
        entry.id = "11111111-1111-1111-1111-111111111111"
        entry.name = "ANA Masters"
        entry.slug = "ana-masters"
        entry.status = "published"
        entry.location = "chicago"
        entry.industry = "marketing"
        entry.format = "in-person"
        entry.audience_segment = "enterprise-500"
        entry.price_bracket = "500--1500"
        entry.start_date = date(2026, 6, 22)
        entry.end_date = date(2026, 6, 26)
        entry.event_dates_raw = "Jun 22, 2026 - Jun 26, 2026"
        entry.logo_url = ""
        entry.event_url = "https://example.com"
        entry.ticket_url = "https://example.com/tickets"
        entry.organiser_name = "ANA"
        entry.short_description = "Short blurb"
        entry.meta_title = "ANA Meta Title"
        entry.meta_description = "Meta description here"
        entry.payload = {
            "Speaker Detail": "Industry Experts",
            "Projected Attendees": "1,500",
            "Card 1 Heading": "Founders/CEO Breakdown",
            "Card 1 Stats": "Enterprise:35%",
            "Who should attend": "CMOs and ABM leaders",
            "Who should not attend": "B2C marketers",
            "event_description": "<p>Full description</p>",
        }

        data = _serialize_directory_entry(entry, score=72)
        self.assertEqual(data["source"], "directory")
        self.assertIsNone(data["vector_score"])
        self.assertEqual(data["match"], "keyword")
        self.assertEqual(data["meta_title"], "ANA Meta Title")
        self.assertEqual(data["speaker_detail"], "Industry Experts")
        self.assertEqual(data["projected_attendees"], "1,500")
        self.assertEqual(data["card_1_heading"], "Founders/CEO Breakdown")
        self.assertEqual(data["who_should_attend"], "CMOs and ABM leaders")
        self.assertEqual(data["event_description"], "<p>Full description</p>")
        self.assertEqual(data["payload"]["speaker_detail"], "Industry Experts")
        self.assertEqual(data["icp_fit_score"], 72)

        vector_data = _serialize_directory_entry(
            entry, score=90, vector_score=0.81
        )
        self.assertEqual(vector_data["match"], "vector")
        self.assertEqual(vector_data["vector_score"], 0.81)
