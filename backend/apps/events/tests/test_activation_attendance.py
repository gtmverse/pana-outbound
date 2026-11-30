"""Activation ↔ lead attendance helpers."""

from django.test import SimpleTestCase

from apps.qr.utils import append_utm


class AppendUtmActivationAttributionTests(SimpleTestCase):
    def test_appends_qr_slug_and_activation_id(self):
        url = append_utm(
            "https://share.example/f/abc?event_id=e1",
            campaign="event-1",
            qr_type="REGISTRATION",
            qr_slug="Slug12Ab",
            activation_id="11111111-1111-1111-1111-111111111111",
        )
        self.assertIn("utm_source=pana", url)
        self.assertIn("utm_medium=qr", url)
        self.assertIn("qr_slug=Slug12Ab", url)
        self.assertIn(
            "activation_id=11111111-1111-1111-1111-111111111111",
            url,
        )
        self.assertIn("event_id=e1", url)
