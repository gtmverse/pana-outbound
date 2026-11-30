from django.test import TestCase, override_settings
from unittest.mock import patch

from apps.pre_event_signals.services.scrape_runner import (
    celery_workers_available,
    queue_or_run_scrape,
)


class ScrapeRunnerTests(TestCase):
    @override_settings(CELERY_TASK_ALWAYS_EAGER=True)
    def test_workers_available_when_eager(self):
        self.assertTrue(celery_workers_available())

    @override_settings(CELERY_TASK_ALWAYS_EAGER=True)
    @patch("apps.pre_event_signals.tasks.run_pre_event_scrape")
    def test_eager_mode_returns_completed(self, mock_run):
        mock_run.return_value = {"processed": 2}
        mode, payload = queue_or_run_scrape("cfg-1")
        self.assertEqual(mode, "completed")
        self.assertEqual(payload["processed"], 2)
        mock_run.assert_called_once_with("cfg-1")
