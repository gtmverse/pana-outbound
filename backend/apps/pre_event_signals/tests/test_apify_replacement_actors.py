"""
Replacement actors for the removed apify/* LinkedIn and Twitter actors (Nov 2026).
Payloads follow each actor's documented example output.
"""

from unittest.mock import patch

from django.test import SimpleTestCase

from apps.pre_event_signals.services import apify_service
from apps.pre_event_signals.services.apify_payloads import (
    normalize_linkedin_post,
    normalize_linkedin_profile,
    normalize_linkedin_reaction,
    normalize_twitter_post,
)
from apps.pre_event_signals.services.apify_validation import (
    TWITTER_POST_RAW_FIELDS,
    validate_actor_output,
)

TWEET = {
    "type": "tweet",
    "id": "1728108619189874825",
    "url": "https://x.com/janedoe/status/1728108619189874825",
    "twitterUrl": "https://twitter.com/janedoe/status/1728108619189874825",
    "text": "See you at #TechWeek",
    "retweetCount": 3,
    "replyCount": 2,
    "likeCount": 10,
    "quoteCount": 1,
    "createdAt": "Fri Nov 24 17:49:36 +0000 2026",
    "author": {
        "type": "user",
        "userName": "janedoe",
        "url": "https://x.com/janedoe",
        "name": "Jane Doe",
        "description": "VP Ops at Acme",
        "profilePicture": "https://pbs.twimg.com/jane.jpg",
    },
}

REACTION = {
    "id": "urn:li:fsd_reaction:(urn:li:fsd_profile:ACoAAAMHAag,urn:li:ugcPost:1,0)",
    "reactionType": "PRAISE",
    "actor": {
        "id": "ACoAAAMHAag",
        "name": "Sam Lee",
        "linkedinUrl": "https://www.linkedin.com/in/ACoAAAMHAag",
        "position": "Head of Packaging at Acme",
        "pictureUrl": "https://media.licdn.com/sam.jpg",
    },
    "postId": "1",
}

PROFILE_POST = {
    "type": "post",
    "id": "7329207003942125568",
    "linkedinUrl": "https://www.linkedin.com/posts/williamhgates_activity-7329207003942125568-_gfJ",
    "content": "Speaking at #TechWeek next month.",
    "author": {
        "publicIdentifier": "williamhgates",
        "type": "profile",
        "name": "Bill Gates",
        "linkedinUrl": "https://www.linkedin.com/in/williamhgates?miniProfileUrn=urn%3Ali%3Afsd_profile%3AACo",
        "info": "Chair, Gates Foundation",
        "avatar": {"url": "https://media.licdn.com/bill.jpg", "width": 800},
    },
    "postedAt": {"timestamp": 1747419119821, "date": "2025-05-16T18:11:59.821Z"},
    "engagement": {"likes": 2916, "comments": 328, "shares": 153, "reactions": []},
}

PROFILE = {
    "id": "ACoAACLevxs",
    "publicIdentifier": "towhid-rahman",
    "linkedinUrl": "https://www.linkedin.com/in/towhid-rahman",
    "firstName": "Towhid",
    "lastName": "Rahman",
    "headline": "Regulatory Toxicologist",
    "location": {"linkedinText": "Los Angeles, California, United States"},
    "currentPosition": [{"companyName": "Acme Pharma"}],
}


class ReplacementActorPayloadTests(SimpleTestCase):
    def test_tweet_author_is_read_from_nested_author(self):
        row = normalize_twitter_post(TWEET)
        self.assertEqual(row["handle"], "janedoe")
        self.assertEqual(row["fullName"], "Jane Doe")
        self.assertEqual(row["profileUrl"], "https://x.com/janedoe")
        self.assertEqual(row["avatarUrl"], "https://pbs.twimg.com/jane.jpg")
        self.assertEqual(row["likesCount"], 16)
        self.assertEqual(row["url"], TWEET["url"])

    def test_tweet_validation_accepts_nested_author(self):
        result = validate_actor_output([TWEET], TWITTER_POST_RAW_FIELDS, "apidojo/tweet-scraper")
        self.assertTrue(result["valid"], result)

    def test_non_tweet_rows_are_skipped(self):
        self.assertIsNone(normalize_twitter_post({"type": "mock_tweet", "noResults": True}))

    def test_reaction_actor_maps_to_engager(self):
        row = normalize_linkedin_reaction(REACTION, source_post_url="https://www.linkedin.com/posts/x")
        self.assertEqual(row["fullName"], "Sam Lee")
        self.assertEqual(row["headline"], "Head of Packaging at Acme")
        self.assertEqual(row["profileUrl"], "https://www.linkedin.com/in/ACoAAAMHAag")
        self.assertEqual(row["avatarUrl"], "https://media.licdn.com/sam.jpg")
        self.assertEqual(row["reactionType"], "PRAISE")

    def test_profile_post_maps_like_a_hashtag_post(self):
        row = normalize_linkedin_post(PROFILE_POST)
        self.assertEqual(row["handle"], "williamhgates")
        self.assertEqual(row["profileUrl"], "https://www.linkedin.com/in/williamhgates")
        self.assertEqual(row["headline"], "Chair, Gates Foundation")
        self.assertEqual(row["text"], "Speaking at #TechWeek next month.")
        self.assertEqual(row["postUrl"], PROFILE_POST["linkedinUrl"])
        self.assertEqual(row["likesCount"], 2916 + 328 + 153)
        self.assertEqual(row["avatarUrl"], "https://media.licdn.com/bill.jpg")
        self.assertTrue(str(row["postedAt"]).startswith("2025-05-16"))

    def test_profile_flattens_name_company_and_url(self):
        row = normalize_linkedin_profile(PROFILE)
        self.assertEqual(row["fullName"], "Towhid Rahman")
        self.assertEqual(row["linkedinUrl"], "https://www.linkedin.com/in/towhid-rahman")
        self.assertEqual(row["company"], "Acme Pharma")
        self.assertEqual(row["headline"], "Regulatory Toxicologist")


class ReplacementActorInputTests(SimpleTestCase):
    """Each scrape sends the input fields its actor's schema defines."""

    def _run(self, fn, *args, items=None, **kwargs):
        with patch.object(apify_service, "run_actor", return_value={"items": items or []}) as run:
            out = fn(*args, **kwargs)
        actor, payload = run.call_args.args[0], run.call_args.args[1]
        return out, actor, payload

    def test_twitter_hashtag_input(self):
        out, actor, payload = self._run(apify_service.scrape_twitter_hashtag, "techweek", items=[TWEET])
        self.assertEqual(actor, "apidojo/tweet-scraper")
        self.assertEqual(payload, {"searchTerms": ["#techweek"], "maxItems": 100, "sort": "Latest"})
        self.assertEqual(out["normalized_count"], 1)

    def test_twitter_profile_input(self):
        out, actor, payload = self._run(apify_service.scrape_twitter_user_posts, "@janedoe", limit=5, items=[TWEET])
        self.assertEqual(payload["twitterHandles"], ["janedoe"])
        self.assertEqual(payload["maxItems"], 5)
        self.assertEqual(out[0]["handle"], "janedoe")

    def test_reactions_input(self):
        _, actor, payload = self._run(apify_service.scrape_linkedin_post_engagers, "https://www.linkedin.com/posts/x")
        self.assertEqual(actor, "harvestapi/linkedin-post-reactions")
        self.assertEqual(payload["posts"], ["https://www.linkedin.com/posts/x"])
        self.assertEqual(payload["profileScraperMode"], "short")

    def test_profile_posts_input_and_normalized_output(self):
        out, actor, payload = self._run(
            apify_service.scrape_linkedin_profile_posts, "https://www.linkedin.com/in/williamhgates", limit=7, items=[PROFILE_POST]
        )
        self.assertEqual(actor, "harvestapi/linkedin-profile-posts")
        self.assertEqual(payload, {"targetUrls": ["https://www.linkedin.com/in/williamhgates"], "maxPosts": 7})
        self.assertEqual(out[0]["text"], "Speaking at #TechWeek next month.")

    def test_profile_input(self):
        out, actor, payload = self._run(apify_service.scrape_linkedin_profile, "https://www.linkedin.com/in/towhid-rahman", items=[PROFILE])
        self.assertEqual(actor, "harvestapi/linkedin-profile-scraper")
        self.assertEqual(payload["queries"], ["https://www.linkedin.com/in/towhid-rahman"])
        self.assertEqual(out[0]["fullName"], "Towhid Rahman")

    def test_profile_search_input(self):
        out, actor, payload = self._run(apify_service.search_linkedin_profiles, "Towhid Rahman Acme", limit=3, items=[PROFILE])
        self.assertEqual(actor, "harvestapi/linkedin-profile-search")
        self.assertEqual(payload, {"searchQuery": "Towhid Rahman Acme", "maxItems": 3, "profileScraperMode": "Short"})
        self.assertEqual(out[0]["linkedinUrl"], "https://www.linkedin.com/in/towhid-rahman")

    def test_linkedin_event_speakers_skipped_without_actor(self):
        with patch.object(apify_service, "run_actor") as run:
            self.assertEqual(apify_service.scrape_linkedin_event_speakers("https://www.linkedin.com/events/1"), [])
        run.assert_not_called()
