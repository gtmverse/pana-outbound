"""What one scheduler tick does when a real event's worth of people are due.

The dispatcher was written for tens and read as though it would scale: a
hardcoded 60 per tick, two step queries per enrolment, and every due row pulled
out of the database only for most of them to be skipped. At 10,000 due that is
a fortnight of ticks and 20,000 needless queries, and a reminder timed for two
hours before the doors open reaches the back of the list long after they shut.
"""

from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.db import connection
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

STEPS_TABLE = 'whatsapp_campaign_steps'


class TickThroughputTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='throughput@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Throughput WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        now = timezone.now()
        # start_datetime/end_datetime are derived from these on save.
        starts_at = now + timedelta(days=2)
        ends_at = now + timedelta(days=2, hours=3)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Big Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
            end_date=ends_at.date(), end_time=ends_at.time(),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Big',
            trigger_type='form_submitted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='registration_confirmation',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=2,
            template_type='pre_event_reminder', delay_days=1,
        )

    def _enroll(self, count, *, due_since=1):
        """`count` people, all due, the first the longest-waiting."""
        now = timezone.now()
        made = []
        for i in range(count):
            lead = Lead.objects.create(
                workspace=self.workspace, event=self.event,
                person=Person.objects.create(
                    full_name=f'P{i}', primary_phone=f'91900{i:07d}',
                ),
                first_name=f'P{i}', phone=f'91900{i:07d}',
                whatsapp_phone=f'91900{i:07d}', source='manual',
            )
            made.append(WhatsAppCampaignEnrollment.objects.create(
                campaign=self.campaign, lead=lead, current_step_order=1,
                status='active',
                next_send_at=now - timedelta(minutes=due_since + count - i),
            ))
        return made

    def _run(self):
        from apps.whatsapp.tasks import process_whatsapp_campaign_enrollments

        with patch(
            'apps.whatsapp.tasks.send_registration_confirmation_task.delay',
        ) as send:
            result = process_whatsapp_campaign_enrollments()
        return result, send

    @override_settings(WHATSAPP_MAX_SENDS_PER_TICK=4)
    def test_a_tick_dispatches_up_to_its_ceiling(self):
        with patch('apps.whatsapp.tasks.MAX_SENDS_PER_TICK', 4):
            self._enroll(10)
            result, send = self._run()

        self.assertEqual(send.call_count, 4)
        self.assertIn('deferred 6', result)

    def test_the_rest_stay_due_rather_than_being_dropped(self):
        with patch('apps.whatsapp.tasks.MAX_SENDS_PER_TICK', 4):
            self._enroll(10)
            self._run()

        still_due = WhatsAppCampaignEnrollment.objects.filter(
            campaign=self.campaign, status='active', current_step_order=1,
        ).count()
        self.assertEqual(still_due, 6)

    def test_two_ticks_get_through_more_than_one(self):
        with patch('apps.whatsapp.tasks.MAX_SENDS_PER_TICK', 4):
            self._enroll(10)
            self._run()
            _, send = self._run()

        self.assertEqual(send.call_count, 4)

    def test_the_longest_waiting_go_first(self):
        # Without an order the slice is whatever the database feels like, so the
        # same unlucky people could be deferred tick after tick.
        made = self._enroll(6)
        oldest = [e.lead.phone for e in made[:2]]

        with patch('apps.whatsapp.tasks.MAX_SENDS_PER_TICK', 2):
            _, send = self._run()

        dispatched = [call.args[1] for call in send.call_args_list]
        for phone in oldest:
            self.assertTrue(
                any(phone in str(d) for d in dispatched),
                f'{phone} waited longest and should have gone first, got {dispatched}',
            )

    def test_it_does_not_read_the_steps_once_per_person(self):
        # Two step lookups per enrolment is 20,000 queries at 10,000 due, all
        # for the same two rows.
        self._enroll(12)

        with CaptureQueriesContext(connection) as ctx:
            self._run()

        step_queries = [q for q in ctx.captured_queries if STEPS_TABLE in q['sql']]
        self.assertLessEqual(
            len(step_queries), 3,
            f'steps re-read {len(step_queries)} times for 12 enrolments',
        )

    def test_nobody_due_is_not_an_error(self):
        result, send = self._run()
        self.assertEqual(send.call_count, 0)
        self.assertIn('Processed 0', result)

    def test_a_paused_campaign_sends_nothing_however_many_are_due(self):
        self._enroll(5)
        self.campaign.status = 'paused'
        self.campaign.save(update_fields=['status'])

        _, send = self._run()
        self.assertEqual(send.call_count, 0)


class SweepFanOutTest(TestCase):
    """The event-level sweeps queue one task per attendee with no ceiling.

    Streaming them is not a cap — everyone still gets queued — it only stops the
    whole attendee list being built in memory before the first send.
    """

    def setUp(self):
        self.user = User.objects.create_user(
            email='sweep@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Sweep WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        now = timezone.now()
        starts_at = now + timedelta(minutes=30)
        ends_at = now + timedelta(hours=2)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Swept',
            start_date=starts_at.date(), start_time=starts_at.time(),
            end_date=ends_at.date(), end_time=ends_at.time(),
            status='active',
            whatsapp_reminder_enabled=True,
            whatsapp_reminder_offset=timedelta(minutes=30),
        )
        for i in range(7):
            Lead.objects.create(
                workspace=self.workspace, event=self.event,
                person=Person.objects.create(
                    full_name=f'A{i}', primary_phone=f'91800{i:07d}',
                ),
                first_name=f'A{i}', phone=f'91800{i:07d}',
                whatsapp_phone=f'91800{i:07d}',
                status='qualified', source='manual',
            )

    def test_every_eligible_attendee_is_queued(self):
        from apps.whatsapp.tasks import check_and_dispatch_pre_event_reminders

        with patch(
            'apps.whatsapp.tasks.send_pre_event_reminder_task.delay',
        ) as send:
            check_and_dispatch_pre_event_reminders()

        self.assertEqual(send.call_count, 7)

    def test_someone_who_opted_out_is_left_alone(self):
        from apps.whatsapp.tasks import check_and_dispatch_pre_event_reminders

        Lead.objects.filter(first_name='A0').update(whatsapp_opt_out=True)

        with patch(
            'apps.whatsapp.tasks.send_pre_event_reminder_task.delay',
        ) as send:
            check_and_dispatch_pre_event_reminders()

        self.assertEqual(send.call_count, 6)
