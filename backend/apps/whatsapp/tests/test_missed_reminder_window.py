"""A reminder that has missed its moment is not sent late.

The organiser sets the timing — "a day before the event starts". Somebody who
registers on the morning of the event reaches that step with the moment already
gone, and the scheduler used to clamp it to now: a confirmation, then seconds
later a message telling them not to forget the thing they had just signed up
for. Neither what the organiser configured nor anything the recipient needed.

Skipped, not halted. The thank-you afterwards is still owed, and a thank-you
that runs late is still a thank-you — only a reminder stops being one.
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
from apps.whatsapp.tasks import process_whatsapp_campaign_enrollments
from apps.whatsapp.utils import step_window_missed
from apps.workspaces.models.workspace import Workspace


class StepWindowMissedTest(TestCase):
    """The rule on its own."""

    def setUp(self):
        self.now = timezone.now()
        self.event = type('E', (), {
            'start_datetime': self.now + timedelta(hours=3),
            'end_datetime': self.now + timedelta(hours=5),
        })()

    def _step(self, anchor, **delay):
        return type('S', (), {
            'delay_anchor': anchor,
            'delay_days': delay.get('days', 0),
            'delay_hours': delay.get('hours', 0),
            'delay_minutes': delay.get('minutes', 0),
        })()

    def test_a_day_before_an_event_three_hours_away_has_been_missed(self):
        self.assertTrue(
            step_window_missed(self._step('before_event_start', days=1),
                               self.now, self.event),
        )

    def test_an_hour_before_an_event_three_hours_away_has_not(self):
        self.assertFalse(
            step_window_missed(self._step('before_event_start', hours=1),
                               self.now, self.event),
        )

    def test_a_thank_you_is_never_treated_as_missed(self):
        # Late is fine for a thank-you; it is still a thank-you.
        self.assertFalse(
            step_window_missed(self._step('after_event_end', hours=2),
                               self.now + timedelta(days=9), self.event),
        )

    def test_a_step_counted_from_the_previous_message_is_never_missed(self):
        self.assertFalse(
            step_window_missed(self._step('previous_step', days=1),
                               self.now, self.event),
        )

    def test_an_event_with_no_date_is_never_missed(self):
        self.assertFalse(
            step_window_missed(self._step('before_event_start', days=1),
                               self.now, None),
        )


class LateRegistrantTest(TestCase):
    """The whole sweep, for somebody who registers on the day."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='late@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(
            name='Late WS', owner=self.user, is_whatsapp_enabled=True,
        )
        # Three hours out, so "a day before" is yesterday.
        starts_at = timezone.now() + timedelta(hours=3)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Today Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
            end_date=starts_at.date(),
            end_time=(starts_at + timedelta(hours=2)).time(),
            timezone='UTC', status='active',
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Late C',
            trigger_type='form_submitted', status='active',
        )
        self.reminder = WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='pre_event_reminder',
            delay_anchor='before_event_start', delay_days=1,
        )
        self.thank_you = WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=2,
            template_type='post_event_thank_you',
            delay_anchor='after_event_end', delay_hours=2,
        )
        phone = '919000055001'
        self.lead = Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name='L', primary_phone=phone),
            first_name='L', phone=phone, source='form',
        )
        self.enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=self.lead,
            current_step_order=1, status='active',
            next_send_at=timezone.now() - timedelta(seconds=5),
        )

    def _tick(self):
        with patch('apps.whatsapp.tasks.send_pre_event_reminder_task.delay') as rem, \
             patch('apps.whatsapp.tasks.send_post_event_thankyou_task.delay') as ty:
            process_whatsapp_campaign_enrollments()
        return rem, ty

    def test_the_missed_reminder_is_not_sent(self):
        reminder, _ = self._tick()
        self.assertFalse(
            reminder.called,
            'a reminder set for a day before was sent on the day anyway',
        )

    def test_the_sequence_carries_on_to_the_thank_you(self):
        self._tick()

        self.enrollment.refresh_from_db()
        self.assertEqual(
            self.enrollment.current_step_order, 2,
            'skipping the reminder stranded the enrolment',
        )
        self.assertEqual(self.enrollment.status, 'active')
        self.assertIsNotNone(self.enrollment.next_send_at)

    def test_the_thank_you_still_goes_out_after_the_event(self):
        self._tick()

        WhatsAppCampaignEnrollment.objects.filter(pk=self.enrollment.pk).update(
            next_send_at=timezone.now() - timedelta(seconds=5),
        )
        _, thank_you = self._tick()

        self.assertTrue(
            thank_you.called,
            'the thank-you was lost along with the skipped reminder',
        )

    def test_a_reminder_still_in_its_window_is_sent(self):
        # The same shape, but the organiser asked for an hour before.
        self.reminder.delay_days = 0
        self.reminder.delay_hours = 1
        self.reminder.save(update_fields=['delay_days', 'delay_hours'])

        reminder, _ = self._tick()

        self.assertTrue(
            reminder.called,
            'a reminder whose moment has not passed was skipped',
        )
