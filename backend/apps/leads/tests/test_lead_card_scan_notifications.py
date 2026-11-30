"""Bulk card scan batch-complete summary notifications."""

from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.leads.models.card_scan import LeadCardScanBatch, LeadCardScanItem
from apps.leads.services.lead_card_scan_service import (
    aggregate_recent_card_scan_summary,
    build_card_scan_batch_summary,
    card_scan_notification_group_key,
    emit_card_scan_batch_completed_notification,
    refresh_batch_stats,
)
from apps.notifications.handlers.lead import handle_lead_card_scan_batch_completed
from apps.notifications.models import Notification, NotificationEvent
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


@override_settings(CELERY_TASK_ALWAYS_EAGER=True)
class CardScanBatchNotificationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="scan-notify@test.com",
            password="secret123",
            name="Scanner",
        )
        self.workspace = Workspace.objects.create(name="Scan Notify WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.batch = LeadCardScanBatch.objects.create(
            workspace=self.workspace,
            created_by=self.user,
            status=LeadCardScanBatch.Status.PROCESSING,
            stats={},
        )

    def _add_item(
        self, *, status, outcome="", filename="card.jpg", error="", batch=None
    ):
        return LeadCardScanItem.objects.create(
            batch=batch or self.batch,
            status=status,
            outcome=outcome,
            original_filename=filename,
            error_message=error,
        )

    def test_summary_includes_created_failed_and_filenames(self):
        self._add_item(
            status=LeadCardScanItem.Status.COMPLETED,
            outcome=LeadCardScanItem.Outcome.CREATED,
            filename="ok.jpg",
        )
        self._add_item(
            status=LeadCardScanItem.Status.FAILED,
            outcome=LeadCardScanItem.Outcome.FAILED,
            filename="bad.jpg",
            error="Upload missing or incomplete in storage",
        )
        self._add_item(
            status=LeadCardScanItem.Status.SKIPPED,
            outcome=LeadCardScanItem.Outcome.SKIPPED,
            filename="no-email.jpg",
            error="No email found on card",
        )
        refresh_batch_stats(self.batch)
        self.batch.refresh_from_db()
        summary = build_card_scan_batch_summary(self.batch)
        self.assertIn("created", summary["title"].lower())
        self.assertIn("failed", summary["title"].lower())
        self.assertIn("bad.jpg", summary["description"])
        self.assertIn("no-email.jpg", summary["description"])

    @patch("apps.notifications.emitters.emit_notification_event")
    def test_refresh_emits_once_when_batch_becomes_terminal(self, mock_emit):
        self._add_item(
            status=LeadCardScanItem.Status.COMPLETED,
            outcome=LeadCardScanItem.Outcome.CREATED,
        )
        self._add_item(
            status=LeadCardScanItem.Status.FAILED,
            outcome=LeadCardScanItem.Outcome.FAILED,
            error="OCR failed",
        )
        refresh_batch_stats(self.batch)
        self.batch.refresh_from_db()
        self.assertEqual(self.batch.status, LeadCardScanBatch.Status.PARTIAL)
        mock_emit.assert_called_once()
        args, kwargs = mock_emit.call_args
        self.assertEqual(args[0], str(self.workspace.id))
        self.assertEqual(args[1], "lead.card_scan_batch_completed")
        self.assertEqual(args[2]["batch_id"], str(self.batch.id))
        self.assertEqual(args[2]["recipient_id"], str(self.user.id))

        mock_emit.reset_mock()
        refresh_batch_stats(self.batch)
        mock_emit.assert_not_called()

    @patch("apps.notifications.emitters.emit_notification_event")
    def test_emit_skipped_without_created_by(self, mock_emit):
        batch = LeadCardScanBatch.objects.create(
            workspace=self.workspace,
            created_by=None,
            status=LeadCardScanBatch.Status.COMPLETED,
            stats={"total": 1, "completed": 1, "created": 1},
        )
        emit_card_scan_batch_completed_notification(batch)
        mock_emit.assert_not_called()

    def test_handler_creates_in_app_notification(self):
        self.batch.status = LeadCardScanBatch.Status.PARTIAL
        self.batch.stats = {"created": 1, "failed": 1, "total": 2}
        self.batch.completed_at = timezone.now()
        self.batch.save(
            update_fields=["status", "stats", "completed_at", "updated_at"]
        )
        event = NotificationEvent.objects.create(
            workspace=self.workspace,
            event_type="lead.card_scan_batch_completed",
            payload={
                "batch_id": str(self.batch.id),
                "recipient_id": str(self.user.id),
                "status": "partial",
                "title": "Card scan finished with issues: 1 created, 1 failed",
                "description": "bad.jpg: Upload missing",
                "target_url": f"/leads?cardScanBatch={self.batch.id}",
                "stats": {"created": 1, "failed": 1},
            },
            status="pending",
        )
        handle_lead_card_scan_batch_completed(event)
        notif = Notification.objects.get(
            recipient=self.user,
            verb="card_scan_batch_completed",
        )
        self.assertEqual(notif.category, "lead")
        self.assertIn("created", notif.title.lower())
        self.assertEqual(
            notif.idempotency_key,
            f"lead.card_scan_batch:{self.batch.id}:{self.user.id}",
        )
        self.assertIn("cardScanBatch=", notif.target_url)
        self.assertTrue(notif.group_key.startswith("lead.card_scan:"))

    def test_handler_groups_rapid_batches_into_one_notification(self):
        now = timezone.now()
        batch_a = LeadCardScanBatch.objects.create(
            workspace=self.workspace,
            created_by=self.user,
            status=LeadCardScanBatch.Status.COMPLETED,
            stats={"total": 1, "completed": 1, "created": 1, "recaptured": 0},
            completed_at=now,
        )
        batch_b = LeadCardScanBatch.objects.create(
            workspace=self.workspace,
            created_by=self.user,
            status=LeadCardScanBatch.Status.COMPLETED,
            stats={"total": 1, "completed": 1, "created": 0, "recaptured": 1},
            completed_at=now + timedelta(seconds=5),
        )

        event_a = NotificationEvent.objects.create(
            workspace=self.workspace,
            event_type="lead.card_scan_batch_completed",
            payload={
                "batch_id": str(batch_a.id),
                "recipient_id": str(self.user.id),
                "title": "Card scan finished: 1 created",
                "stats": batch_a.stats,
                "target_url": f"/leads?cardScanBatch={batch_a.id}",
            },
        )
        handle_lead_card_scan_batch_completed(event_a)

        event_b = NotificationEvent.objects.create(
            workspace=self.workspace,
            event_type="lead.card_scan_batch_completed",
            payload={
                "batch_id": str(batch_b.id),
                "recipient_id": str(self.user.id),
                "title": "Card scan finished: 1 updated",
                "stats": batch_b.stats,
                "target_url": f"/leads?cardScanBatch={batch_b.id}",
            },
        )
        handle_lead_card_scan_batch_completed(event_b)

        notifs = Notification.objects.filter(
            recipient=self.user,
            verb="card_scan_batch_completed",
        )
        self.assertEqual(notifs.count(), 1)
        notif = notifs.get()
        self.assertEqual(notif.group_count, 2)
        self.assertIn("1 created", notif.title)
        self.assertIn("1 updated", notif.title)
        self.assertEqual(
            notif.group_key,
            card_scan_notification_group_key(
                workspace_id=self.workspace.id,
                recipient_id=self.user.id,
            ),
        )

    def test_aggregate_recent_sums_window_batches(self):
        now = timezone.now()
        LeadCardScanBatch.objects.create(
            workspace=self.workspace,
            created_by=self.user,
            status=LeadCardScanBatch.Status.COMPLETED,
            stats={"total": 1, "completed": 1, "created": 1},
            completed_at=now,
        )
        LeadCardScanBatch.objects.create(
            workspace=self.workspace,
            created_by=self.user,
            status=LeadCardScanBatch.Status.COMPLETED,
            stats={"total": 1, "completed": 1, "recaptured": 1},
            completed_at=now,
        )
        # Outside window — ignored
        LeadCardScanBatch.objects.create(
            workspace=self.workspace,
            created_by=self.user,
            status=LeadCardScanBatch.Status.COMPLETED,
            stats={"total": 1, "completed": 1, "created": 9},
            completed_at=now - timedelta(minutes=10),
        )
        summary = aggregate_recent_card_scan_summary(
            workspace_id=self.workspace.id,
            recipient_id=self.user.id,
        )
        self.assertEqual(summary["stats"]["created"], 1)
        self.assertEqual(summary["stats"]["recaptured"], 1)
        self.assertEqual(summary["batch_count"], 2)
        self.assertIn("1 created", summary["title"])
        self.assertIn("1 updated", summary["title"])

    def test_duplicate_handler_event_does_not_inflate_group_count(self):
        self.batch.status = LeadCardScanBatch.Status.COMPLETED
        self.batch.stats = {"total": 1, "completed": 1, "created": 1}
        self.batch.completed_at = timezone.now()
        self.batch.save(
            update_fields=["status", "stats", "completed_at", "updated_at"]
        )
        payload = {
            "batch_id": str(self.batch.id),
            "recipient_id": str(self.user.id),
            "title": "Card scan finished: 1 created",
            "stats": self.batch.stats,
        }
        for _ in range(2):
            event = NotificationEvent.objects.create(
                workspace=self.workspace,
                event_type="lead.card_scan_batch_completed",
                payload=payload,
            )
            handle_lead_card_scan_batch_completed(event)

        notif = Notification.objects.get(
            recipient=self.user,
            verb="card_scan_batch_completed",
        )
        self.assertEqual(notif.group_count, 1)
