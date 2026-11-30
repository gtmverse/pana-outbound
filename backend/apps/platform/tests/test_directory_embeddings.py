from datetime import date, timedelta
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from django.test import SimpleTestCase, TestCase, override_settings
from django.utils.text import slugify

from apps.platform.models.event_directory import (
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.platform.services.directory_embeddings import (
    backfill_published_embeddings,
    content_hash,
    entry_embedding_text,
    is_embeddable,
    skip_embedding_sync,
    sync_entry_embedding,
)

_FAKE_VECTOR = [0.01] * 1536


def _entry_ns(**overrides):
    payload = overrides.pop("payload", {})
    data = {
        "name": "SaaStr Annual",
        "industry": "SaaS",
        "location": "San Mateo, USA",
        "format": "In-person",
        "audience_segment": "Enterprise (500+)",
        "price_bracket": "$3000+",
        "start_date": date.today() + timedelta(days=30),
        "end_date": date.today() + timedelta(days=32),
        "event_dates_raw": "",
        "organiser_name": "SaaStr",
        "short_description": "SaaS founder conference",
        "meta_title": "",
        "meta_description": "",
        "payload": payload,
        "status": EventDirectoryStatus.PUBLISHED,
    }
    data.update(overrides)
    return SimpleNamespace(**data)


class EntryEmbeddingTextTests(SimpleTestCase):
    def test_includes_core_fields_and_payload(self):
        text = entry_embedding_text(
            _entry_ns(
                payload={
                    "who_should_attend": "SaaS CROs",
                    "Event Description": "Booths and keynotes",
                }
            )
        )
        self.assertIn("Event: SaaStr Annual", text)
        self.assertIn("Industry: SaaS", text)
        self.assertIn("Location: San Mateo, USA", text)
        self.assertIn("SaaS CROs", text)
        self.assertIn("Booths and keynotes", text)

    def test_hash_changes_when_description_changes(self):
        a = content_hash(entry_embedding_text(_entry_ns(short_description="A")))
        b = content_hash(entry_embedding_text(_entry_ns(short_description="B")))
        self.assertNotEqual(a, b)

    def test_drafts_are_not_embeddable(self):
        self.assertFalse(
            is_embeddable(_entry_ns(status=EventDirectoryStatus.DRAFT))
        )
        self.assertTrue(
            is_embeddable(_entry_ns(status=EventDirectoryStatus.PUBLISHED))
        )

    def test_blank_name_is_not_embeddable(self):
        self.assertFalse(is_embeddable(_entry_ns(name="  ")))


class SheetPublishStatusTests(SimpleTestCase):
    def test_spreadsheet_status_published_is_embeddable(self):
        from apps.platform.services.sheet_sync import sheet_row_to_entry_fields

        published = sheet_row_to_entry_fields(
            {"name": "Expo", "status": "published", "short_description": "Buyers"}
        )
        draft = sheet_row_to_entry_fields(
            {"name": "Expo", "status": "draft", "short_description": "Buyers"}
        )
        self.assertEqual(published["status"], EventDirectoryStatus.PUBLISHED)
        self.assertTrue(is_embeddable(_entry_ns(**{k: published[k] for k in (
            "name", "status", "short_description"
        ) if k in published})))
        self.assertEqual(draft["status"], EventDirectoryStatus.DRAFT)
        self.assertFalse(is_embeddable(_entry_ns(status=draft["status"], name="Expo")))


class DirectoryEmbeddingSyncTests(TestCase):
    def _create_entry(self, *, status=EventDirectoryStatus.PUBLISHED, name="Expo"):
        slug = slugify(f"{name}-{uuid4().hex[:8]}")
        with skip_embedding_sync():
            return EventDirectoryEntry.objects.create(
                name=name,
                slug=slug,
                status=status,
                location="Boston",
                industry="SaaS",
                short_description="Cloud buyers",
            )

    @override_settings(OPENAI_API_KEY="")
    def test_skips_when_api_key_missing(self):
        entry = self._create_entry()
        self.assertEqual(sync_entry_embedding(entry), "skipped")
        entry.refresh_from_db()
        self.assertIsNone(entry.embedding)

    @override_settings(OPENAI_API_KEY="sk-test")
    @patch(
        "apps.platform.services.directory_embeddings.embed_texts",
        return_value=[_FAKE_VECTOR],
    )
    def test_embeds_manually_published_row(self, mock_embed):
        entry = self._create_entry(status=EventDirectoryStatus.PUBLISHED, name="Manual Summit")
        self.assertEqual(sync_entry_embedding(entry), "embedded")
        entry.refresh_from_db()
        self.assertEqual(len(entry.embedding), 1536)
        self.assertEqual(entry.embedding[:3], _FAKE_VECTOR[:3])
        self.assertEqual(entry.embedding_model, "text-embedding-3-small")
        self.assertTrue(entry.embedding_hash)
        mock_embed.assert_called_once()

    @override_settings(OPENAI_API_KEY="sk-test")
    @patch(
        "apps.platform.services.directory_embeddings.embed_texts",
        return_value=[_FAKE_VECTOR],
    )
    def test_skips_unchanged_hash(self, mock_embed):
        entry = self._create_entry()
        self.assertEqual(sync_entry_embedding(entry), "embedded")
        mock_embed.reset_mock()
        entry.refresh_from_db()
        self.assertEqual(sync_entry_embedding(entry), "unchanged")
        mock_embed.assert_not_called()

    @override_settings(OPENAI_API_KEY="sk-test")
    @patch(
        "apps.platform.services.directory_embeddings.embed_texts",
        return_value=[_FAKE_VECTOR],
    )
    def test_clears_embedding_when_unpublished(self, mock_embed):
        entry = self._create_entry()
        self.assertEqual(sync_entry_embedding(entry), "embedded")
        with skip_embedding_sync():
            entry.status = EventDirectoryStatus.DRAFT
            entry.save(update_fields=["status", "updated_at"])
        self.assertEqual(sync_entry_embedding(entry), "cleared")
        entry.refresh_from_db()
        self.assertIsNone(entry.embedding)
        self.assertEqual(entry.embedding_hash, "")

    @override_settings(OPENAI_API_KEY="sk-test")
    @patch("apps.platform.services.directory_embeddings.embed_texts")
    def test_backfill_embeds_published_including_manual(self, mock_embed):
        mock_embed.side_effect = lambda texts: [_FAKE_VECTOR for _ in texts]
        published = self._create_entry(name="Published Manual")
        draft = self._create_entry(status=EventDirectoryStatus.DRAFT, name="Draft Only")
        stats = backfill_published_embeddings(force=True)
        self.assertGreaterEqual(stats["embedded"], 1)
        published.refresh_from_db()
        draft.refresh_from_db()
        self.assertTrue(published.embedding)
        self.assertIsNone(draft.embedding)

    @override_settings(OPENAI_API_KEY="sk-test")
    @patch(
        "apps.platform.services.directory_embeddings.embed_texts",
        return_value=[_FAKE_VECTOR],
    )
    def test_bulk_sync_publish_embeds_unpublished_row(self, mock_embed):
        from apps.platform.services.sheet_sync import run_bulk_sync
        from apps.users.models import User

        user = User.objects.create_user(
            email="dir-admin@acme.com",
            password="SecurePass123!",
            name="Dir Admin",
        )
        entry = self._create_entry(
            status=EventDirectoryStatus.DRAFT,
            name="Unpublished Summit",
        )
        self.assertIsNone(entry.embedding)

        stats = run_bulk_sync(
            user=user,
            updates=[
                {
                    "id": str(entry.id),
                    "name": entry.name,
                    "status": "published",
                    "location": "Boston",
                    "industry": "SaaS",
                    "short_description": "Cloud buyers",
                }
            ],
        )

        self.assertEqual(stats["updated"], 1)
        entry.refresh_from_db()
        self.assertEqual(entry.status, EventDirectoryStatus.PUBLISHED)
        self.assertEqual(len(entry.embedding), 1536)
        mock_embed.assert_called()

    @override_settings(OPENAI_API_KEY="sk-test")
    @patch(
        "apps.platform.services.directory_embeddings.embed_texts",
        return_value=[_FAKE_VECTOR],
    )
    def test_bulk_sync_unpublish_clears_embedding(self, mock_embed):
        from apps.platform.services.sheet_sync import run_bulk_sync
        from apps.users.models import User

        user = User.objects.create_user(
            email="dir-admin-2@acme.com",
            password="SecurePass123!",
            name="Dir Admin",
        )
        entry = self._create_entry(name="Live Then Draft")
        self.assertEqual(sync_entry_embedding(entry), "embedded")

        run_bulk_sync(
            user=user,
            updates=[
                {
                    "id": str(entry.id),
                    "name": entry.name,
                    "status": "draft",
                    "location": "Boston",
                    "industry": "SaaS",
                    "short_description": "Cloud buyers",
                }
            ],
        )

        entry.refresh_from_db()
        self.assertEqual(entry.status, EventDirectoryStatus.DRAFT)
        self.assertIsNone(entry.embedding)


class DirectoryVectorRecommendTests(SimpleTestCase):
    @patch(
        "apps.platform.services.directory_embeddings.search_directory_embeddings",
        return_value={},
    )
    def test_keyword_search_still_used_when_vectors_empty(self, _mock_search):
        from apps.events.services.directory_recommend import prompt_search_tokens

        self.assertEqual(
            prompt_search_tokens("SaaS conferences in Europe"),
            ["saas", "europe"],
        )

    def test_serialize_marks_vector_matches(self):
        from apps.events.services.directory_recommend import _serialize_directory_entry

        entry = SimpleNamespace(
            id="11111111-1111-1111-1111-111111111111",
            name="SaaStr Annual",
            slug="saastr-annual",
            status="published",
            location="San Francisco",
            industry="saas",
            format="in-person",
            audience_segment="",
            price_bracket="",
            start_date=None,
            end_date=None,
            event_dates_raw="",
            logo_url="",
            event_url="",
            ticket_url="",
            organiser_name="",
            short_description="SaaS founders",
            meta_title="",
            meta_description="",
            payload={},
        )
        data = _serialize_directory_entry(entry, score=80, vector_score=0.64)
        self.assertEqual(data["source"], "directory")
        self.assertEqual(data["match"], "vector")
        self.assertEqual(data["vector_score"], 0.64)
