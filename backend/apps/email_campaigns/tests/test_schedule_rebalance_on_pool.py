"""Pause-before-capacity-edit + rebalance-on-activate for sequences."""

from datetime import time, timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.email_campaigns.models import (
    EmailSequence,
    EnrollmentStatus,
    MailboxConnection,
    MailboxConnectionStatus,
    MailboxProvider,
    SequenceEnrollment,
    SequenceStatus,
    SequenceStep,
)
from apps.email_campaigns.services.sequence_ops import (
    PAUSE_BEFORE_CAPACITY_EDIT_MESSAGE,
    capacity_schedule_signature,
    rebalance_active_sequence_after_capacity_change,
)
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class PauseBeforeCapacityEditTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='pause-capacity@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Pause Capacity',
            slug='pause-capacity',
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        today = timezone.localdate()
        self.mb_a = MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.GMAIL,
            email_address='a@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            daily_send_limit=10,
            daily_send_reset_at=today,
        )
        self.mb_b = MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.OUTLOOK,
            email_address='b@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            daily_send_limit=10,
            daily_send_reset_at=today,
        )
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name='Active Seq',
            status=SequenceStatus.ACTIVE,
            timezone='UTC',
            send_window_start=time(9, 0),
            send_window_end=time(17, 0),
            send_weekdays=[0, 1, 2, 3, 4],
            sender_pool=[{'mailbox_id': str(self.mb_a.id), 'weight': 1}],
            sender_connection=self.mb_a,
            trigger_type='manual_enrollment',
            created_by=self.user,
        )
        SequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            delay_days=0,
            subject='Hello',
            body_html='<p>Hi</p>',
            is_enabled=True,
        )
        person = Person.objects.create(
            primary_email='lead@example.com',
            full_name='Lead',
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email='lead@example.com',
            first_name='Lead',
            source='manual',
            captured_by=self.user,
            consent_given=True,
        )
        self.enrollment = SequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=self.lead,
            status=EnrollmentStatus.ACTIVE,
            current_step_order=1,
            next_send_at=timezone.now() + timedelta(days=3),
            sender_connection=self.mb_a,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = (
            f'/api/v1/{self.workspace.id}/email-sequences/{self.sequence.id}/'
        )

    def test_api_rejects_pool_change_while_active(self):
        old_next = self.enrollment.next_send_at
        with patch(
            'apps.email_campaigns.api.views.workspace_has_email_campaigns_access',
            return_value=True,
        ):
            resp = self.client.patch(
                self.url,
                {
                    'sender_pool': [
                        {'mailbox_id': str(self.mb_a.id), 'weight': 1},
                        {'mailbox_id': str(self.mb_b.id), 'weight': 1},
                    ],
                },
                format='json',
            )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        body = resp.json()
        flat = ' '.join(
            str(v) for v in (body.get('non_field_errors') or [body])
        )
        if isinstance(body, dict) and 'non_field_errors' not in body:
            # DRF may return {"detail": ...} or raw string list
            flat = str(body)
        self.assertIn('Pause this campaign', flat)
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.next_send_at, old_next)
        self.sequence.refresh_from_db()
        self.assertEqual(len(self.sequence.sender_pool), 1)

    def test_api_allows_name_change_while_active(self):
        with patch(
            'apps.email_campaigns.api.views.workspace_has_email_campaigns_access',
            return_value=True,
        ):
            resp = self.client.patch(
                self.url,
                {'name': 'Still Active'},
                format='json',
            )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.sequence.refresh_from_db()
        self.assertEqual(self.sequence.name, 'Still Active')

    def test_paused_allows_pool_change_then_activate_rebalances(self):
        self.sequence.status = SequenceStatus.PAUSED
        self.sequence.save(update_fields=['status', 'updated_at'])
        old_next = self.enrollment.next_send_at

        with patch(
            'apps.email_campaigns.api.views.workspace_has_email_campaigns_access',
            return_value=True,
        ):
            patch_resp = self.client.patch(
                self.url,
                {
                    'sender_pool': [
                        {'mailbox_id': str(self.mb_a.id), 'weight': 1},
                        {'mailbox_id': str(self.mb_b.id), 'weight': 1},
                    ],
                },
                format='json',
            )
        self.assertEqual(patch_resp.status_code, status.HTTP_200_OK)
        self.assertFalse(patch_resp.data.get('schedule_rebalanced'))

        with patch(
            'apps.email_campaigns.api.views.workspace_has_email_campaigns_access',
            return_value=True,
        ):
            act = self.client.post(f'{self.url}activate/')
        self.assertEqual(act.status_code, status.HTTP_200_OK)
        self.enrollment.refresh_from_db()
        self.assertNotEqual(self.enrollment.next_send_at, old_next)
        self.assertEqual(self.enrollment.sender_connection_id, self.mb_a.id)

    def test_mailbox_limit_blocked_when_active_sequence_uses_it(self):
        url = f'/api/v1/{self.workspace.id}/mailbox-connections/{self.mb_a.id}/'
        resp = self.client.patch(
            url,
            {'daily_send_limit': 50},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('Pause this campaign', resp.data.get('error', ''))
        self.mb_a.refresh_from_db()
        self.assertEqual(self.mb_a.daily_send_limit, 10)

    def test_mailbox_limit_ok_when_sequence_paused(self):
        self.sequence.status = SequenceStatus.PAUSED
        self.sequence.save(update_fields=['status', 'updated_at'])
        url = f'/api/v1/{self.workspace.id}/mailbox-connections/{self.mb_a.id}/'
        resp = self.client.patch(
            url,
            {'daily_send_limit': 50},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.mb_a.refresh_from_db()
        self.assertEqual(self.mb_a.daily_send_limit, 50)

    def test_helper_still_skips_when_unchanged(self):
        sig = capacity_schedule_signature(self.sequence)
        n = rebalance_active_sequence_after_capacity_change(
            self.sequence,
            previous_signature=sig,
        )
        self.assertEqual(n, 0)
        self.assertIn('Pause', PAUSE_BEFORE_CAPACITY_EDIT_MESSAGE)
