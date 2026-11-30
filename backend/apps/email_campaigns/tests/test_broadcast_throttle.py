"""Tests for throttled broadcast estimate, freeze, and capacity."""

from datetime import time
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.email_campaigns.models import (
    CampaignRecipientStatus,
    CampaignStatus,
    EmailCampaign,
    EmailCampaignRecipient,
    MailboxConnection,
    MailboxConnectionStatus,
    MailboxProvider,
)
from apps.email_campaigns.services.audience import audience_filter_to_params
from apps.email_campaigns.services.broadcast import (
    clamp_per_mailbox_daily_limit,
    estimate_send,
    freeze_audience,
    mailbox_remaining_for_campaign,
    resolve_campaign_sender_with_capacity,
    start_broadcast_campaign,
)
from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class AudienceFilterParamsTests(TestCase):
    def test_includes_leads_list_keys_and_flt(self):
        params = audience_filter_to_params({
            'assigned_to': 'mine',
            'pana_lifecycle_stage': 'lead',
            'attendee_type': 'speaker',
            'flt': ['company|contains|Acme', 'email|contains|a'],
            'status': 'all',
        })
        self.assertEqual(params['assigned_to'], 'mine')
        self.assertEqual(params['pana_lifecycle_stage'], 'lead')
        self.assertEqual(params['attendee_type'], 'speaker')
        self.assertEqual(len(params['flt']), 2)
        self.assertNotIn('status', params)


class BroadcastThrottleTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='bcast@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Bcast WS', slug='bcast-ws')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.mb = MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.GMAIL,
            email_address='send@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            daily_send_limit=500,
        )
        self.campaign = EmailCampaign.objects.create(
            workspace=self.workspace,
            name='Throttle test',
            subject='Hello',
            body_html='<p>Hi</p>',
            sender_pool=[{'mailbox_id': str(self.mb.id), 'weight': 1}],
            sender_connection=self.mb,
            per_mailbox_daily_limit=40,
            timezone='UTC',
            send_window_start=time(0, 0),
            send_window_end=time(23, 59),
            require_consent=False,
        )
        for i in range(3):
            person = Person.objects.create(
                primary_email=f'lead{i}@example.com',
                full_name=f'Lead {i}',
            )
            Lead.objects.create(
                workspace=self.workspace,
                person=person,
                email=f'lead{i}@example.com',
                display_name=f'Lead {i}',
                consent_given=True,
            )

    def test_clamp_daily_limit(self):
        self.assertEqual(clamp_per_mailbox_daily_limit(10), 30)
        self.assertEqual(clamp_per_mailbox_daily_limit(80), 50)
        self.assertEqual(clamp_per_mailbox_daily_limit(40), 40)

    def test_estimate_days(self):
        estimate = estimate_send(self.campaign)
        self.assertEqual(estimate['recipient_count'], 3)
        self.assertEqual(estimate['daily_capacity'], 40)
        self.assertEqual(estimate['estimated_days'], 1)
        self.assertEqual(estimate['mailbox_count'], 1)

    def test_freeze_audience(self):
        total = freeze_audience(self.campaign)
        self.assertEqual(total, 3)
        self.assertEqual(
            EmailCampaignRecipient.objects.filter(campaign=self.campaign).count(),
            3,
        )
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.total_recipients, 3)

    def test_capacity_respects_campaign_daily_cap(self):
        freeze_audience(self.campaign)
        for recipient in EmailCampaignRecipient.objects.filter(campaign=self.campaign):
            recipient.status = CampaignRecipientStatus.SENT
            recipient.mailbox_connection = self.mb
            recipient.sent_at = timezone.now()
            recipient.save()
        self.mb.daily_send_count = 500
        self.mb.daily_send_reset_at = timezone.now().date()
        self.mb.save(update_fields=['daily_send_count', 'daily_send_reset_at'])
        self.assertEqual(mailbox_remaining_for_campaign(self.campaign, self.mb), 0)
        self.assertIsNone(resolve_campaign_sender_with_capacity(self.campaign))

    @patch(
        'apps.email_campaigns.services.sender_pool.random.uniform',
        return_value=0.5,
    )
    def test_capacity_aware_pick(self, _mock):
        picked = resolve_campaign_sender_with_capacity(self.campaign)
        self.assertEqual(picked.id, self.mb.id)

    def test_start_sets_sending(self):
        start_broadcast_campaign(self.campaign)
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, CampaignStatus.SENDING)
        self.assertEqual(self.campaign.total_recipients, 3)
