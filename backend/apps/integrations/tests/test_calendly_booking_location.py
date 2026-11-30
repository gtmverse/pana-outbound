"""Calendly booking sends a location the event type is configured for."""

from unittest.mock import MagicMock, patch

from django.test import SimpleTestCase

from apps.integrations.api.calendly import _calendly_invitee_location, _pick_calendly_location

EVENT_TYPE = 'https://api.calendly.com/event_types/abc'


class PickCalendlyLocationTests(SimpleTestCase):
    def test_prefers_conference(self):
        self.assertEqual(
            _pick_calendly_location(
                [{'kind': 'physical', 'location': 'HQ'}, {'kind': 'google_conference'}]
            ),
            {'kind': 'google_conference'},
        )

    def test_physical_uses_configured_address(self):
        self.assertEqual(
            _pick_calendly_location([{'kind': 'physical', 'location': 'Chennai office'}]),
            {'kind': 'physical', 'location': 'Chennai office'},
        )

    def test_skips_outbound_call_and_uses_ask_invitee(self):
        self.assertEqual(
            _pick_calendly_location([{'kind': 'outbound_call'}, {'kind': 'ask_invitee'}]),
            {'kind': 'ask_invitee', 'location': 'To be confirmed'},
        )

    def test_none_when_no_supported_location(self):
        self.assertIsNone(_pick_calendly_location([]))
        self.assertIsNone(_pick_calendly_location(None))
        self.assertIsNone(_pick_calendly_location([{'kind': 'outbound_call'}]))


class CalendlyInviteeLocationTests(SimpleTestCase):
    @patch('apps.integrations.api.calendly._calendly_get')
    def test_reads_event_type_locations(self, mock_get):
        mock_get.return_value = MagicMock(
            status_code=200,
            **{'json.return_value': {'resource': {'locations': [{'kind': 'zoom_conference'}]}}},
        )
        self.assertEqual(
            _calendly_invitee_location(MagicMock(), EVENT_TYPE), {'kind': 'zoom_conference'}
        )

    @patch('apps.integrations.api.calendly._calendly_get')
    def test_failure_returns_none(self, mock_get):
        mock_get.return_value = MagicMock(status_code=404)
        self.assertIsNone(_calendly_invitee_location(MagicMock(), EVENT_TYPE))

    @patch('apps.integrations.api.calendly._calendly_get')
    def test_ignores_non_calendly_uri(self, mock_get):
        self.assertIsNone(_calendly_invitee_location(MagicMock(), 'https://evil.example/x'))
        mock_get.assert_not_called()
