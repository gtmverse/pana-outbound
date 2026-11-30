"""Two small defects with outsized consequences.

1. The status webhook looked a message log up with .get() on `message_id`, which
   is indexed but not unique. A duplicate raised MultipleObjectsReturned, which
   escaped to the view as a 500 — and Meta redelivers a batch it got a 500 for,
   so one duplicate row could pin the webhook in a permanent retry loop. The
   invitation lookup a few lines below had already been fixed for exactly this;
   the status lookup was missed.

2. `set-opt-out` filtered the Lead update by workspace but not the enrollment
   update, so a request mixing the caller's own lead id with ids from another
   workspace unsubscribed that workspace's people from their own campaigns.
"""

from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models import WhatsAppMessageLog
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


class WebhookDuplicateMessageIdTest(TestCase):
    """A repeated message_id must not 500 the webhook."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='wh-dup@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Webhook Dup WS')
        starts_at = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Dup Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        # Two campaigns on one event is the ordinary way two log rows exist for
        # the same person and template — the unique constraint is per campaign.
        self.campaign_a = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='A',
            trigger_type='form_submitted', status='active',
        )
        self.campaign_b = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='B',
            trigger_type='form_submitted', status='active',
        )

    def _payload(self, message_id, status_value, errors=None):
        entry = {'id': message_id, 'status': status_value}
        if errors:
            entry['errors'] = errors
        return {
            'entry': [{
                'changes': [{
                    'value': {'statuses': [entry]},
                }],
            }],
        }

    def test_duplicate_message_id_does_not_raise(self):
        from apps.whatsapp.services.webhook import process_webhook_payload

        for campaign in (self.campaign_a, self.campaign_b):
            WhatsAppMessageLog.objects.create(
                event=self.event, campaign=campaign,
                recipient_phone='919000000021',
                template_name='pre_event_reminder',
                message_id='wamid.DUPLICATE',
                status='sent',
            )

        # Before the fix this raised MultipleObjectsReturned, which the view
        # turned into a 500 and Meta answered by resending forever.
        process_webhook_payload(self._payload('wamid.DUPLICATE', 'delivered'))

        updated = WhatsAppMessageLog.objects.filter(
            message_id='wamid.DUPLICATE', status='delivered',
        ).count()
        self.assertEqual(updated, 1)

    def test_a_single_match_still_updates_normally(self):
        from apps.whatsapp.services.webhook import process_webhook_payload

        log = WhatsAppMessageLog.objects.create(
            event=self.event, campaign=self.campaign_a,
            recipient_phone='919000000022',
            template_name='pre_event_reminder',
            message_id='wamid.SINGLE',
            status='sent',
        )

        process_webhook_payload(self._payload('wamid.SINGLE', 'read'))

        log.refresh_from_db()
        self.assertEqual(log.status, 'read')

    def test_a_failure_still_records_its_reason(self):
        from apps.whatsapp.services.webhook import process_webhook_payload

        log = WhatsAppMessageLog.objects.create(
            event=self.event, campaign=self.campaign_a,
            recipient_phone='919000000023',
            template_name='pre_event_reminder',
            message_id='wamid.FAILED',
            status='sent',
        )

        process_webhook_payload(self._payload(
            'wamid.FAILED', 'failed',
            errors=[{'message': 'Template paused'}],
        ))

        log.refresh_from_db()
        self.assertEqual(log.status, 'failed')
        self.assertEqual(log.error_message, 'Template paused')

    def test_an_unknown_message_id_is_ignored_not_fatal(self):
        from apps.whatsapp.services.webhook import process_webhook_payload

        process_webhook_payload(self._payload('wamid.NEVER_SEEN', 'delivered'))


class OptOutWorkspaceIsolationTest(TestCase):
    """set-opt-out must not reach into another workspace's enrollments."""

    def setUp(self):
        self.client = APIClient()
        self.attacker = User.objects.create_user(
            email='optout-a@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Mine WS')
        WorkspaceMembership.objects.create(
            user=self.attacker, workspace=self.workspace, role='owner',
        )
        self.client.force_authenticate(user=self.attacker)

        self.victim_workspace = Workspace.objects.create(name='Theirs WS')
        self.victim_user = User.objects.create_user(
            email='optout-b@example.com', password='password',
        )

        self.mine = self._campaign_with_lead(
            self.workspace, self.attacker, 'Mine', '919000000031',
        )
        self.theirs = self._campaign_with_lead(
            self.victim_workspace, self.victim_user, 'Theirs', '919000000032',
        )

    def _campaign_with_lead(self, workspace, owner, name, phone):
        starts_at = timezone.now() + timedelta(days=1)
        event = Event.objects.create(
            workspace=workspace, owner=owner, name=f'{name} Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        campaign = WhatsAppCampaign.objects.create(
            workspace=workspace, event=event, name=name,
            trigger_type='form_submitted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign, step_order=1,
            template_type='registration_confirmation',
        )
        lead = Lead.objects.create(
            workspace=workspace, event=event,
            person=Person.objects.create(full_name=name, primary_phone=phone),
            first_name=name, phone=phone, source='manual',
        )
        enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=campaign, lead=lead, status='active',
            next_send_at=timezone.now() + timedelta(hours=1),
        )
        return {'campaign': campaign, 'lead': lead, 'enrollment': enrollment}

    def _set_opt_out(self, lead_ids):
        return self.client.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/'
            f'{self.mine["campaign"].id}/set-opt-out/',
            {'lead_ids': lead_ids, 'opted_out': True},
            format='json',
        )

    def test_another_workspaces_enrollment_is_untouched(self):
        # Mixing one of my own ids in is what got past the `updated` guard.
        resp = self._set_opt_out([
            str(self.mine['lead'].id),
            str(self.theirs['lead'].id),
        ])
        self.assertEqual(resp.status_code, 200)
        # Only my own lead was counted.
        self.assertEqual(resp.data['updated_count'], 1)

        theirs = self.theirs['enrollment']
        theirs.refresh_from_db()
        self.assertEqual(theirs.status, 'active')
        self.assertIsNotNone(theirs.next_send_at)

        self.theirs['lead'].refresh_from_db()
        self.assertFalse(self.theirs['lead'].whatsapp_opt_out)

    def test_my_own_enrollment_is_still_stopped(self):
        # The scoping must not cost the behaviour the endpoint exists for.
        resp = self._set_opt_out([str(self.mine['lead'].id)])
        self.assertEqual(resp.status_code, 200)

        mine = self.mine['enrollment']
        mine.refresh_from_db()
        self.assertEqual(mine.status, 'unsubscribed')
        self.assertIsNone(mine.next_send_at)

        self.mine['lead'].refresh_from_db()
        self.assertTrue(self.mine['lead'].whatsapp_opt_out)
