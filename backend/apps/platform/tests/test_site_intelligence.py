"""Unit tests for site intelligence helpers (no network / OpenAI)."""

from unittest.mock import patch

import requests
from django.test import SimpleTestCase

from apps.platform.services.site_intelligence.assets import (
    absolute_url,
    enrich_entities_with_assets,
    harvest_page_assets,
)
from apps.platform.services.site_intelligence.browser import (
    extract_iframe_srcs,
    html_looks_like_embed_shell,
    page_text_is_thin,
)
from apps.platform.services.site_intelligence.classify import classify_page
from apps.platform.services.site_intelligence.crawler import (
    build_seed_candidates,
    canonical_page_key,
    extract_labeled_same_host_links,
    _extract_locs_from_sitemap_xml,
    _merge_discovery_source,
    html_to_text,
    normalize_url,
    same_registrable_host,
    scrape_target_block_reason,
)
from apps.platform.services.site_intelligence.language import (
    detect_html_lang,
    detect_page_language,
    detect_text_language,
)
from apps.platform.services.site_intelligence.normalize import merge_entities
from apps.platform.services.site_intelligence.runner import _default_options


class CrawlerHelpersTests(SimpleTestCase):
    def test_normalize_url_adds_scheme(self):
        self.assertTrue(normalize_url("example.com/event").startswith("https://"))

    def test_same_host(self):
        self.assertTrue(
            same_registrable_host(
                "https://www.example.com/a",
                "https://example.com/b",
            )
        )
        self.assertFalse(
            same_registrable_host("https://a.com", "https://b.com")
        )

    def test_seed_candidates_include_speakers(self):
        urls = build_seed_candidates("https://conf.example.com/2026")
        joined = " ".join(urls)
        self.assertIn("/speakers", joined)
        self.assertIn("/sponsors", joined)
        self.assertIn("/orateurs", joined)
        self.assertIn("/aussteller", joined)
        self.assertIn("/attendees", joined)
        self.assertIn("/participants", joined)

    def test_seed_hints_attach_to_origin_not_deep_path(self):
        urls = build_seed_candidates(
            "https://www.austinshrm.org/Partner-with-Us"
        )
        # Multilingual/path hints must hang off site origin, not /Partner-with-Us/...
        bad = [u for u in urls if "/Partner-with-Us/" in u]
        self.assertEqual(bad, [])
        self.assertIn("https://www.austinshrm.org/speakers", urls)
        self.assertIn("https://www.austinshrm.org/orateurs", urls)

    def test_extract_labeled_same_host_links(self):
        html = """
        <html><body>
          <a href="/Our-Speakers">Our Speakers</a>
          <a href="https://www.austinshrm.org/Our-Partners">Partners</a>
          <a href="https://other.com/speakers">External</a>
          <a href="#section">Anchor</a>
        </body></html>
        """
        links = extract_labeled_same_host_links(
            html, "https://www.austinshrm.org/Partner-with-Us"
        )
        urls = {row["url"] for row in links}
        self.assertIn("https://www.austinshrm.org/Our-Speakers", urls)
        self.assertIn("https://www.austinshrm.org/Our-Partners", urls)
        self.assertFalse(any("other.com" in u for u in urls))
        speakers = next(r for r in links if "Our-Speakers" in r["url"])
        self.assertEqual(speakers["label"], "Our Speakers")

    def test_merge_discovery_source_equal_preference(self):
        self.assertEqual(_merge_discovery_source("page_link", "sitemap"), "both")
        self.assertEqual(_merge_discovery_source("sitemap", "page_link"), "both")
        self.assertEqual(_merge_discovery_source("path_guess", "sitemap"), "sitemap")
        self.assertEqual(_merge_discovery_source("path_guess", "page_link"), "page_link")

    def test_default_options_follow_internal_links(self):
        # Explicit off → seed-only mode
        off = _default_options({"follow_internal_links": False, "max_pages": 10})
        self.assertFalse(off["follow_internal_links"])
        # Explicit on
        on = _default_options({"follow_internal_links": True})
        self.assertTrue(on["follow_internal_links"])
        # Legacy jobs (key missing) keep multi-page / BFS behavior
        legacy = _default_options({"max_pages": 15})
        self.assertTrue(legacy["follow_internal_links"])

    def test_parse_urlset_and_sitemapindex(self):
        urlset = """<?xml version="1.0" encoding="UTF-8"?>
        <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <url><loc>https://conf.example.com/speakers</loc></url>
          <url><loc>https://conf.example.com/logo.png</loc></url>
          <url><loc>https://other.com/speakers</loc></url>
        </urlset>
        """
        pages, nested = _extract_locs_from_sitemap_xml(urlset)
        self.assertIn("https://conf.example.com/speakers", pages)
        # Parser returns locs; host/asset filtering happens in fetch_sitemap_urls
        self.assertIn("https://conf.example.com/logo.png", pages)
        self.assertEqual(nested, [])

        index = """<?xml version="1.0"?>
        <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <sitemap><loc>https://conf.example.com/sitemap-pages.xml</loc></sitemap>
        </sitemapindex>
        """
        pages2, nested2 = _extract_locs_from_sitemap_xml(index)
        self.assertEqual(pages2, [])
        self.assertIn("https://conf.example.com/sitemap-pages.xml", nested2)

    def test_blocks_localhost_and_app_domain(self):
        self.assertTrue(
            scrape_target_block_reason(
                "http://localhost:3000/platform/site-scrapes/abc"
            )
        )
        self.assertTrue(scrape_target_block_reason("http://127.0.0.1:3000/"))
        self.assertFalse(
            scrape_target_block_reason("https://www.austinshrm.org/Our-Speakers")
        )

    def test_canonical_page_key_collapses_www(self):
        self.assertEqual(
            canonical_page_key("https://www.austinshrm.org/Our-Speakers"),
            canonical_page_key("https://austinshrm.org/Our-Speakers/"),
        )
        self.assertNotEqual(
            canonical_page_key("https://www.austinshrm.org/Our-Speakers"),
            canonical_page_key("https://www.austinshrm.org/Our-Partners"),
        )

    def test_timeout_error_detection(self):
        from apps.platform.services.site_intelligence.crawler import _is_timeout_error

        self.assertTrue(_is_timeout_error("Read timed out. (read timeout=15)"))
        self.assertTrue(_is_timeout_error(requests.exceptions.ReadTimeout()))
        self.assertFalse(_is_timeout_error("Connection refused"))

    @patch("apps.platform.services.site_intelligence.crawler.requests.get")
    @patch("apps.platform.services.site_intelligence.crawler.time.sleep", return_value=None)
    def test_fetch_page_retries_on_timeout(self, _sleep, mock_get):
        from apps.platform.services.site_intelligence.crawler import fetch_page

        mock_get.side_effect = requests.exceptions.ReadTimeout("Read timed out.")
        result = fetch_page(
            "https://example.com/event",
            use_browser=False,
            timeout=(1, 1),
            retries=2,
        )
        self.assertEqual(mock_get.call_count, 3)
        self.assertEqual(result.get("error_kind"), "timeout")
        self.assertIn("timed out", (result.get("error") or "").lower())

    @patch("apps.platform.services.site_intelligence.crawler.fetch_page")
    def test_discover_timeout_message(self, mock_fetch):
        from apps.platform.services.site_intelligence.crawler import discover_site_links

        mock_fetch.return_value = {
            "url": "https://www.amd.com/en/corporate/events/advancing-ai.html",
            "html": "",
            "error": "Read timed out. (read timeout=45)",
            "error_kind": "timeout",
        }
        result = discover_site_links(
            "https://www.amd.com/en/corporate/events/advancing-ai.html",
            use_browser=False,
        )
        self.assertEqual(result.get("error_kind"), "timeout")
        self.assertIn("Timed out", result.get("error") or "")
        self.assertFalse(result.get("candidates"))

    def test_html_to_text_strips_scripts(self):
        html = "<html><script>alert(1)</script><body><h1>Speakers</h1><p>Jane Doe</p></body></html>"
        text = html_to_text(html)
        self.assertIn("Speakers", text)
        self.assertIn("Jane Doe", text)
        self.assertNotIn("alert", text)


class ClassifyTests(SimpleTestCase):
    def test_speakers_path(self):
        result = classify_page("https://x.com/speakers", title="Our Speakers")
        self.assertEqual(result["page_type"], "speakers")
        self.assertGreater(result["confidence"], 0.4)

    def test_sponsors_path(self):
        result = classify_page("https://x.com/partners", text="Thank you sponsors")
        self.assertEqual(result["page_type"], "sponsors")

    def test_french_speakers_path(self):
        result = classify_page("https://x.com/orateurs", title="Nos orateurs")
        self.assertEqual(result["page_type"], "speakers")

    def test_german_exhibitors_path(self):
        result = classify_page("https://x.com/aussteller", title="Aussteller")
        self.assertEqual(result["page_type"], "exhibitors")

    def test_attendees_path(self):
        result = classify_page(
            "https://x.com/attendees",
            title="Who is attending",
        )
        self.assertEqual(result["page_type"], "attendees")


class LanguageTests(SimpleTestCase):
    def test_html_lang(self):
        self.assertEqual(
            detect_html_lang('<html lang="fr-FR"><body>Bonjour</body></html>'),
            "fr",
        )

    def test_french_stopwords(self):
        text = "Les partenaires avec une conférence pour les participants dans le salon"
        self.assertEqual(detect_text_language(text), "fr")

    def test_detect_page_prefers_html_lang(self):
        meta = detect_page_language(
            html='<html lang="de"><body>Hello the and with for from this page</body></html>',
            text="Hello the and with for from this page content here",
        )
        self.assertEqual(meta["language"], "de")
        self.assertEqual(meta["method"], "html_lang")


class NormalizeTests(SimpleTestCase):
    def test_merge_speakers_by_name_company(self):
        rows = [
            {
                "entity_type": "speaker",
                "name": "Jane Doe",
                "company": "Acme",
                "confidence": 0.5,
                "title": "",
            },
            {
                "entity_type": "speaker",
                "name": "Jane Doe",
                "company": "Acme",
                "confidence": 0.9,
                "title": "CEO",
                "linkedin_url": "https://linkedin.com/in/jane",
            },
        ]
        merged = merge_entities(rows)
        self.assertEqual(len(merged), 1)
        self.assertEqual(merged[0]["title"], "CEO")
        self.assertEqual(merged[0]["confidence"], 0.9)

    def test_sponsors_dedupe_by_name(self):
        rows = [
            {"entity_type": "sponsor", "name": "Acme Inc", "confidence": 0.6},
            {"entity_type": "sponsor", "name": "Acme Inc", "tier": "Gold", "confidence": 0.7},
        ]
        merged = merge_entities(rows)
        self.assertEqual(len(merged), 1)
        self.assertEqual(merged[0]["tier"], "Gold")


class AssetsTests(SimpleTestCase):
    def test_absolute_url(self):
        self.assertEqual(
            absolute_url("https://event.example.com/sponsors", "/logos/acme.png"),
            "https://event.example.com/logos/acme.png",
        )

    def test_harvest_logo_and_external_link(self):
        html = """
        <html><body>
          <a href="https://acme.com"><img src="/img/acme-logo.png" alt="Acme Corp logo"></a>
          <a href="https://linkedin.com/company/acme">Acme on LinkedIn</a>
        </body></html>
        """
        assets = harvest_page_assets(html, "https://event.example.com/sponsors")
        self.assertTrue(any("acme-logo" in i["url"] for i in assets["images"]))
        kinds = {l["kind"] for l in assets["links"]}
        self.assertIn("linkedin_url", kinds)
        self.assertIn("website", kinds)

    def test_enrich_fills_photo_and_website(self):
        entities = [
            {
                "entity_type": "sponsor",
                "name": "Acme Corp",
                "photo_url": "",
                "website": "",
                "linkedin_url": "",
                "extraction_method": "llm",
            }
        ]
        assets = {
            "images": [
                {
                    "url": "https://cdn.example.com/acme-logo.png",
                    "alt": "Acme Corp logo",
                    "nearby_text": "Acme Corp",
                }
            ],
            "links": [
                {
                    "url": "https://acme.com",
                    "label": "Visit Acme Corp",
                    "kind": "website",
                }
            ],
        }
        enriched = enrich_entities_with_assets(entities, assets)
        self.assertIn("acme-logo", enriched[0]["photo_url"])
        self.assertEqual(enriched[0]["website"], "https://acme.com")
        self.assertIn("html_assets", enriched[0]["extraction_method"])


class BrowserHeuristicTests(SimpleTestCase):
    def test_thin_text(self):
        self.assertTrue(page_text_is_thin("Loading…"))
        self.assertFalse(
            page_text_is_thin(
                "Speakers " * 50 + "Jane Doe CEO of Acme presenting keynote session"
            )
        )

    def test_spa_shell(self):
        html = '<div id="__next"></div><script src="/app.js"></script>'
        self.assertTrue(page_text_is_thin("Welcome to Event", html))

    def test_whova_iframe_shell_is_thin(self):
        html = """
        <html><body>
          <nav>Menu Welcome Conference</nav>
          <p>Loading...</p>
          <iframe src="https://whova.com/embedded/schedule/austinshrm/"></iframe>
          <p>Powered By Whova</p>
        </body></html>
        """
        text = "Menu Welcome Conference Loading... Powered By Whova"
        self.assertTrue(html_looks_like_embed_shell(html, text))
        self.assertTrue(page_text_is_thin(text, html))
        srcs = extract_iframe_srcs(html, "https://austinshrm.org/ConferenceAgenda")
        self.assertTrue(any("whova.com" in s for s in srcs))


class LineupHeuristicTests(SimpleTestCase):
    def test_extracts_linkedin_people(self):
        from apps.platform.services.site_intelligence.heuristics import (
            extract_people_from_lineup_text,
        )

        text = """
Welcome & keynote
Shopify leadership takes the mic.
Atlee Clark
https://x.com/atleeclark
https://www.linkedin.com/in/atleeclark/
VP, Partners Shopify
VP, Partners
Shopify
Vanessa Lee
https://x.com/vlaurenlee
https://www.linkedin.com/in/vlaurenlee/
VP, Product Shopify
VP, Product
Shopify
Harel Ishay
https://www.linkedin.com/in/harel-ishay/
Founder & CEO EasyTeam
Founder & CEO
EasyTeam
"""
        people = extract_people_from_lineup_text(text, entity_type="speaker")
        names = {p["name"] for p in people}
        self.assertIn("Atlee Clark", names)
        self.assertIn("Vanessa Lee", names)
        self.assertIn("Harel Ishay", names)
        atlee = next(p for p in people if p["name"] == "Atlee Clark")
        self.assertIn("linkedin.com/in/atleeclark", atlee["linkedin_url"])
        self.assertTrue(atlee["twitter_url"])
