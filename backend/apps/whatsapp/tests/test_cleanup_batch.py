"""Four small defects, none of which broke anything loudly.

#25  Retry backoff had no jitter, so a rate limit that throttled a whole tick
     sent every one of those tasks back at Meta in the same instant.
#28  Dead `hello_world` branches that could never be taken.
#26  The RSVP unlock counted a step's delay forward from the reply, ignoring
     delay_anchor — so "2 hours before the event" fired two hours after
     somebody accepted.
#23  "Sent" meant two different things on two screens.
"""

from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.events.models.invitation import EventInvitation
from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models import WhatsAppMessageLog
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.whatsapp.tasks import RETRY_JITTER_RATIO, backoff_with_jitter
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


class RetryJitterTest(TestCase):
    """#25 — simultaneous failures must not come back simultaneously."""

    def test_the_backoff_is_never_shorter_than_intended(self):
        # Jitter only ever adds. Coming back early would hit a rate limit
        # before it had time to clear.
        for retries in range(6):
            self.assertGreaterEqual(
                backoff_with_jitter(30, retries, ceiling=900),
                min(30 * 2 ** retries, 900),
            )

    def test_the_backoff_stays_within_the_jitter_band(self):
        for retries in range(6):
            base = min(30 * 2 ** retries, 900)
            self.assertLessEqual(
                backoff_with_jitter(30, retries, ceiling=900),
                base * (1 + RETRY_JITTER_RATIO) + 1,
            )

    def test_it_still_grows_exponentially(self):
        self.assertLess(
            backoff_with_jitter(2, 0, ceiling=900),
            backoff_with_jitter(2, 5, ceiling=900),
        )

    def test_the_ceiling_holds(self):
        capped = backoff_with_jitter(30, 20, ceiling=900)
        self.assertLessEqual(capped, 900 * (1 + RETRY_JITTER_RATIO) + 1)

    def test_repeated_calls_do_not_all_return_the_same_number(self):
        # The whole point: 500 throttled tasks must land at different moments.
        values = {backoff_with_jitter(30, 3, ceiling=900) for _ in range(40)}
        self.assertGreater(len(values), 1)

    def test_a_negative_retry_count_does_not_explode(self):
        self.assertGreaterEqual(backoff_with_jitter(2, -1, ceiling=900), 2)


class DeadCodeTest(TestCase):
    """#28 — the hello_world branches were unreachable."""

    def test_no_hello_world_branches_remain(self):
        from pathlib import Path

        import apps.whatsapp.tasks as tasks_module

        source = Path(tasks_module.__file__).read_text(encoding='utf-8')
        self.assertNotIn('hello_world', source)

    def test_no_testing_label_remains_in_logging(self):
        from pathlib import Path

        import apps.whatsapp.tasks as tasks_module

        source = Path(tasks_module.__file__).read_text(encoding='utf-8')
        self.assertNotIn('TESTING', source)


class RsvpUnlockAnchorTest(TestCase):
    """#26 — the released step must use the scheduler's own timing."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='anchor@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Anchor WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        # Event is a month away, so "before event start" and "after the reply"
        # are far enough apart to tell apart.
        self.starts_at = timezone.now() + timedelta(days=30)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Anchor Event',
            start_date=self.starts_at.date(), start_time=self.starts_at.time(),
            timezone='UTC',
        )
        self.phone = '919000000101'
        self.lead = Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name='A', primary_phone=self.phone),
            first_name='A', phone=self.phone, source='form',
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Invites',
            trigger_type='rsvp_accepted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='event_invitation',
        )

    def _release(self, step):
        enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=self.lead,
            current_step_order=step.step_order, status='waiting_for_condition',
        )
        invite = EventInvitation.objects.create(
            event=self.event, phone=self.phone, name='A', status='accepted',
        )
        from apps.whatsapp.signals import rsvp_accepted

        rsvp_accepted.send(sender=EventInvitation, invite=invite)
        enrollment.refresh_from_db()
        return enrollment

    def test_a_before_event_step_is_scheduled_against_the_event(self):
        step = WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=2,
            template_type='pre_event_reminder',
            delay_hours=2, delay_anchor='before_event_start',
            wait_for_condition='rsvp_accepted',
        )

        enrollment = self._release(step)

        self.assertEqual(enrollment.status, 'active')
        # Two hours before the event, not two hours after the RSVP.
        expected = self.event.start_datetime - timedelta(hours=2)
        self.assertLess(abs((enrollment.next_send_at - expected).total_seconds()), 60)

    def test_a_previous_step_delay_still_counts_from_the_reply(self):
        # The anchor that was always correct must keep working.
        step = WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=2,
            template_type='registration_confirmation',
            delay_hours=2, delay_anchor='previous_step',
            wait_for_condition='rsvp_accepted',
        )

        enrollment = self._release(step)

        expected = timezone.now() + timedelta(hours=2)
        self.assertLess(abs((enrollment.next_send_at - expected).total_seconds()), 120)


class SentDefinitionTest(TestCase):
    """#23 — both screens must answer "how many were sent" the same way."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='sentdef@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='SentDef WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='admin', is_active=True,
        )
        self.client.force_authenticate(user=self.user)
        starts_at = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='SentDef Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='C',
            trigger_type='form_submitted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='pre_event_reminder',
        )
        # One of each stage, all the same template.
        for i, status in enumerate(['sent', 'delivered', 'read', 'failed', 'queued']):
            WhatsAppMessageLog.objects.create(
                event=self.event, campaign=self.campaign,
                recipient_phone=f'91900000020{i}',
                template_name='pre_event_reminder', status=status,
            )

    def _panel_row(self):
        resp = self.client.get(
            '/api/v1/integrations/whatsapp/campaigns/',
            HTTP_X_WORKSPACE_ID=str(self.workspace.id),
        )
        self.assertEqual(resp.status_code, 200)
        return next(
            r for r in resp.data['results']
            if r['template_id'] == 'pre_event_reminder'
        )

    def _campaign_metrics(self):
        resp = self.client.get(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/'
            f'{self.campaign.id}/analytics/'
        )
        self.assertEqual(resp.status_code, 200)
        return resp.data['steps_metrics'][0]['metrics']

    def test_both_screens_agree(self):
        panel = self._panel_row()
        campaign = self._campaign_metrics()

        for key in ('sent', 'delivered', 'read', 'failed'):
            self.assertEqual(
                panel[key], campaign[key],
                f'{key}: panel={panel[key]} campaign={campaign[key]}',
            )

    def test_sent_counts_everything_that_left(self):
        # sent + delivered + read = 3 messages did leave.
        self.assertEqual(self._panel_row()['sent'], 3)

    def test_delivered_counts_read_messages_too(self):
        self.assertEqual(self._panel_row()['delivered'], 2)

    def test_total_does_not_double_count_the_overlap(self):
        # 5 rows exist; summing overlapping stages would report 8.
        self.assertEqual(self._panel_row()['total'], 5)
