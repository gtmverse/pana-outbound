"""Account card "Sent today" meter: it has to reflect the counters sends actually move."""

from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from apps.linkedin_campaigns.api.serializers import LinkedInConnectionSerializer
from apps.linkedin_campaigns.models import LinkedInConnection
from apps.linkedin_campaigns.services.sender_pool import (
    atomic_increment_connection_send_count,
)
from apps.workspaces.models import Workspace


class ConnectionUsageMeterTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Mathiverse')
        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acct_1',
            linkedin_username='Mathi Ganesh',
            message_daily_limit=40,
            connection_request_daily_limit=30,
            inmail_daily_limit=20,
        )

    def _data(self):
        self.connection.refresh_from_db()
        return LinkedInConnectionSerializer(self.connection).data

    def test_real_sends_move_the_meter(self):
        """A direct message increments message_daily_send_count, never daily_send_count —
        so the meter has to aggregate the per-action buckets or it stays pinned at 0."""
        for _ in range(3):
            self.assertTrue(
                atomic_increment_connection_send_count(self.connection.id, 'direct_message')
            )
        atomic_increment_connection_send_count(self.connection.id, 'connection_request')

        data = self._data()
        self.assertEqual(data['message_daily_send_count'], 3)
        self.assertEqual(data['connection_request_daily_send_count'], 1)
        self.assertEqual(data['daily_send_count'], 0)  # generic bucket untouched
        self.assertEqual(data['daily_actions_used'], 4)
        self.assertEqual(data['daily_actions_limit'], 90)
        self.assertEqual(data['daily_actions_remaining'], 86)

    def test_yesterdays_counters_report_as_zero(self):
        """Counters are only zeroed lazily, so a stale row must not show yesterday's usage."""
        LinkedInConnection.objects.filter(pk=self.connection.pk).update(
            daily_send_reset_at=timezone.localdate() - timedelta(days=1),
            message_daily_send_count=37,
            connection_request_daily_send_count=12,
            daily_send_count=5,
        )

        data = self._data()
        self.assertEqual(data['daily_actions_used'], 0)
        self.assertEqual(data['message_daily_send_count'], 0)
        self.assertEqual(data['daily_actions_remaining'], 90)
        self.assertEqual(data['action_capacity']['message'], 40)
        self.assertEqual(data['available_sending_capacity'], self.connection.daily_send_limit)

    def test_capacity_reflects_todays_usage(self):
        atomic_increment_connection_send_count(self.connection.id, 'inmail')

        data = self._data()
        self.assertEqual(data['action_capacity']['inmail'], 19)
        self.assertEqual(data['daily_actions_used'], 1)
