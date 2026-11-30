"""Two independent paths send the same reminder to the same person.

The event-level sweeps predate campaigns and message every qualified lead on
the event; a campaign step sends the same Meta template. The message log
de-duplicates per campaign, so the sweep's campaign-less row and the campaign's
own row are two different rows and nothing downstream notices. It is the same
trap that delivered the registration confirmation twice.
"""

from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone

from apps.events.models.event import Event
from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


class ReminderSweepOverlapTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='sweepoverlap@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Overlap WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        now = timezone.now()
        # The sweep fires inside a six-minute window around start - offset.
        # Set through the date/time fields an organiser actually fills in —
        # start_datetime/end_datetime are derived from them on save, and setting
        # them directly is what hid the sweeps being dead in production.
        starts_at = now + timedelta(minutes=30)
        ends_at = now + timedelta(hours=2)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Overlapping',
            start_date=starts_at.date(), start_time=starts_at.time(),
            end_date=ends_at.date(), end_time=ends_at.time(),
            status='active',
            whatsapp_reminder_enabled=True,
            whatsapp_reminder_offset=timedelta(minutes=30),
        )
        self.in_campaign = self._lead('InCampaign', '919000000001')
        self.outsider = self._lead('Outsider', '919000000002')

        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Reminders',
            trigger_type='form_submitted', status='active',
        )
        self.step = WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='pre_event_reminder',
        )
        self.enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=self.in_campaign, status='active',
        )

    def _lead(self, name, phone):
        return Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name=name, primary_phone=phone),
            first_name=name, phone=phone, whatsapp_phone=phone,
            status='qualified', source='manual',
        )

    def _sweep(self):
        from apps.whatsapp.tasks import check_and_dispatch_pre_event_reminders

        with patch(
            'apps.whatsapp.tasks.send_pre_event_reminder_task.delay',
        ) as send:
            check_and_dispatch_pre_event_reminders()
        return [call.args[0] for call in send.call_args_list]

    def test_the_sweep_leaves_the_campaigns_people_to_the_campaign(self):
        self.assertNotIn(self.in_campaign.id, self._sweep())

    def test_it_still_reminds_everyone_the_campaign_does_not_cover(self):
        # Standing the whole sweep down would quietly drop the attendees who
        # are in no campaign — which is most of them.
        self.assertIn(self.outsider.id, self._sweep())

    def test_a_draft_campaign_does_not_call_dibs(self):
        # A draft sends nothing, so the sweep is still their only reminder.
        self.campaign.status = 'draft'
        self.campaign.save(update_fields=['status'])

        self.assertIn(self.in_campaign.id, self._sweep())

    def test_a_disabled_step_does_not_call_dibs(self):
        self.step.is_enabled = False
        self.step.save(update_fields=['is_enabled'])

        self.assertIn(self.in_campaign.id, self._sweep())

    def test_someone_removed_from_the_campaign_is_swept_again(self):
        self.enrollment.status = 'removed'
        self.enrollment.save(update_fields=['status'])

        self.assertIn(self.in_campaign.id, self._sweep())

    def test_a_campaign_without_a_reminder_step_does_not_call_dibs(self):
        self.step.template_type = 'registration_confirmation'
        self.step.save(update_fields=['template_type'])

        self.assertIn(self.in_campaign.id, self._sweep())

    def test_a_campaign_on_another_event_does_not_call_dibs(self):
        starts_at = timezone.now() + timedelta(days=3)
        ends_at = starts_at + timedelta(hours=1)
        other = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Elsewhere',
            start_date=starts_at.date(), start_time=starts_at.time(),
            end_date=ends_at.date(), end_time=ends_at.time(),
        )
        self.campaign.event = other
        self.campaign.save(update_fields=['event'])

        self.assertIn(self.in_campaign.id, self._sweep())

    def test_the_check_is_one_query_however_many_attendees(self):
        from apps.whatsapp.services.campaign_enrollment import (
            leads_a_campaign_will_message,
        )
        from django.test.utils import CaptureQueriesContext
        from django.db import connection

        for i in range(20):
            self._lead(f'Extra{i}', f'91910{i:07d}')

        with CaptureQueriesContext(connection) as ctx:
            covered = leads_a_campaign_will_message(
                self.event.id, 'pre_event_reminder',
            )

        self.assertEqual(len(ctx.captured_queries), 1)
        self.assertEqual(covered, {self.in_campaign.id})


class ThankYouSweepOverlapTest(TestCase):
    """The thank-you sweep carries the same duplicate, and the same fix."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='thanksoverlap@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Thanks WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        now = timezone.now()
        started_at = now - timedelta(hours=3)
        ended_at = now - timedelta(minutes=2)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Ended',
            start_date=started_at.date(), start_time=started_at.time(),
            end_date=ended_at.date(), end_time=ended_at.time(),
            status='active',
            whatsapp_thankyou_enabled=True,
            whatsapp_thankyou_offset=timedelta(minutes=2),
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(
                full_name='Attendee', primary_phone='919000000003',
            ),
            first_name='Attendee', phone='919000000003',
            whatsapp_phone='919000000003',
            status='qualified', source='manual',
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Thanks',
            trigger_type='form_submitted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='post_event_thank_you',
        )
        WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=self.lead, status='active',
        )

    def test_the_sweep_leaves_the_campaigns_people_to_the_campaign(self):
        from apps.whatsapp.tasks import check_and_dispatch_post_event_thankyou

        with patch(
            'apps.whatsapp.tasks.send_post_event_thankyou_task.delay',
        ) as send:
            check_and_dispatch_post_event_thankyou()

        self.assertNotIn(
            self.lead.id, [call.args[0] for call in send.call_args_list],
        )


class SweepWindowTest(TestCase):
    """The window has to outlast a missed tick, and repeating must be cheap.

    At a */5 tick and a 6-minute window there was one minute of slack: one
    missed tick — a restart, a deploy, a busy worker — and that event's
    reminders were gone, with nothing to retry them. Widening it means the same
    event is caught by three consecutive ticks, so the repeat passes must not
    re-queue everyone.
    """

    def setUp(self):
        self.user = User.objects.create_user(
            email='window@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Window WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        now = timezone.now()
        # Due eight minutes ago: outside the old six-minute window, inside the
        # new one.
        starts_at = now + timedelta(minutes=22)
        ends_at = now + timedelta(hours=2)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Late',
            start_date=starts_at.date(), start_time=starts_at.time(),
            end_date=ends_at.date(), end_time=ends_at.time(),
            status='active',
            whatsapp_reminder_enabled=True,
            whatsapp_reminder_offset=timedelta(minutes=30),
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(
                full_name='Late', primary_phone='919000000055',
            ),
            first_name='Late', phone='919000000055',
            whatsapp_phone='919000000055',
            status='qualified', source='manual',
        )

    def _sweep(self):
        from apps.whatsapp.tasks import check_and_dispatch_pre_event_reminders

        with patch(
            'apps.whatsapp.tasks.send_pre_event_reminder_task.delay',
        ) as send:
            check_and_dispatch_pre_event_reminders()
        return [call.args[0] for call in send.call_args_list]

    def test_an_event_missed_by_one_tick_is_still_caught(self):
        self.assertIn(self.lead.id, self._sweep())

    def test_the_next_tick_does_not_message_them_again(self):
        from apps.whatsapp.models import WhatsAppMessageLog

        self._sweep()
        WhatsAppMessageLog.objects.create(
            event=self.event, campaign=None,
            recipient_phone='919000000055',
            template_name='pre_event_reminder',
            status=WhatsAppMessageLog.MessageStatus.SENT,
        )
        self.assertNotIn(self.lead.id, self._sweep())

    def test_a_send_that_failed_is_tried_again(self):
        from apps.whatsapp.models import WhatsAppMessageLog

        WhatsAppMessageLog.objects.create(
            event=self.event, campaign=None,
            recipient_phone='919000000055',
            template_name='pre_event_reminder',
            status=WhatsAppMessageLog.MessageStatus.FAILED,
        )
        self.assertIn(self.lead.id, self._sweep())

    def test_an_event_far_outside_the_window_is_left_alone(self):
        self.event.whatsapp_reminder_offset = timedelta(minutes=90)
        self.event.save(update_fields=['whatsapp_reminder_offset'])
        self.assertEqual(self._sweep(), [])
