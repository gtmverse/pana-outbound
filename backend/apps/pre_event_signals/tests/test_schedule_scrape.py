from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.pre_event_signals.models import PreEventSignalConfig
from apps.pre_event_signals.tasks import schedule_all_active_scrapes
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class ScheduleScrapeTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="signals@example.com",
            password="testpass123",
        )
        self.workspace = Workspace.objects.create(name="Signals WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name="Launch Summit",
            start_date=timezone.now().date() + timedelta(days=10),
            end_date=timezone.now().date() + timedelta(days=12),
        )
        self.config = PreEventSignalConfig.objects.create(
            event=self.event,
            workspace=self.workspace,
            hashtags=["#Launch"],
            is_active=False,
            scrape_frequency_hours=24,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.run_url = (
            f"/api/v1/{self.workspace.id}/events/{self.event.id}/signals/run-scrape/"
        )

    @patch("apps.pre_event_signals.api.views.queue_or_run_scrape")
    def test_run_scrape_does_not_enable_schedule(self, mock_queue):
        mock_queue.return_value = ("queued", {"config_id": str(self.config.id)})
        response = self.client.post(self.run_url)
        self.assertEqual(response.status_code, status.HTTP_202_ACCEPTED)
        self.config.refresh_from_db()
        self.assertFalse(self.config.is_active)

    @patch("apps.pre_event_signals.tasks.run_pre_event_scrape.delay")
    def test_beat_skips_manual_configs(self, mock_delay):
        result = schedule_all_active_scrapes()
        self.assertEqual(result["queued"], 0)
        mock_delay.assert_not_called()

    @patch("apps.pre_event_signals.tasks.run_pre_event_scrape.delay")
    def test_beat_queues_scheduled_configs(self, mock_delay):
        self.config.is_active = True
        self.config.save(update_fields=["is_active"])
        result = schedule_all_active_scrapes()
        self.assertEqual(result["queued"], 1)
        mock_delay.assert_called_once_with(str(self.config.id))

    @patch("apps.pre_event_signals.tasks.run_pre_event_scrape.delay")
    def test_beat_deactivates_after_event_end(self, mock_delay):
        self.config.is_active = True
        self.config.save(update_fields=["is_active"])
        self.event.end_date = timezone.now().date() - timedelta(days=1)
        self.event.save(update_fields=["end_date"])
        result = schedule_all_active_scrapes()
        self.assertEqual(result["queued"], 0)
        self.assertEqual(result["deactivated"], 1)
        self.config.refresh_from_db()
        self.assertFalse(self.config.is_active)
        mock_delay.assert_not_called()
