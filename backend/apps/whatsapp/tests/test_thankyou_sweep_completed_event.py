"""The thank-you sweep has to survive the event being auto-completed.

Two pieces of the system disagreed. `check_and_dispatch_post_event_thankyou`
required `status='active'`, while `auto_complete_past_events_for_workspace`
flips an event to `completed` as soon as its end date has passed — and that runs
on any events list or detail request, so it happens the moment anyone opens the
app. The sweep therefore excluded the exact events it exists for.

`end_datetime__lte=now` is the real gate: an event cannot be thanked for before
it has ended, and that filter already says so.
"""

from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone

from apps.events.models.event import Event
from apps.leads.models import Person
from apps.leads.models.activity import LeadActivity
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


class ThankYouSweepCompletedEventTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='thankyou-completed@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Thanks Completed WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )

    def _event(self, *, ended_ago, offset, status='active'):
        now = timezone.now()
        started_at = now - ended_ago - timedelta(hours=3)
        ended_at = now - ended_ago
        return Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Ended',
            start_date=started_at.date(), start_time=started_at.time(),
            end_date=ended_at.date(), end_time=ended_at.time(),
            status=status,
            whatsapp_thankyou_enabled=True,
            whatsapp_thankyou_offset=offset,
        )

    def _checked_in_lead(self, event, phone='919000000009'):
        """An attendee the sweep considers eligible — it only thanks check-ins."""
        lead = Lead.objects.create(
            workspace=self.workspace, event=event,
            person=Person.objects.create(full_name='Attendee', primary_phone=phone),
            first_name='Attendee', phone=phone,
            status='qualified', source='manual',
        )
        LeadActivity.objects.create(
            lead=lead,
            action='event_checkin',
            details='Checked in',
            changes={'event_id': str(event.id)},
        )
        return lead

    def _sweep(self):
        from apps.whatsapp.tasks import check_and_dispatch_post_event_thankyou

        with patch(
            'apps.whatsapp.tasks.send_post_event_thankyou_task.delay',
        ) as send:
            check_and_dispatch_post_event_thankyou()
        return [call.args[0] for call in send.call_args_list]

    def test_a_completed_event_still_gets_its_thank_you(self):
        # The regression: status='completed' is the normal state for an event
        # that has ended, and it used to disqualify the event entirely.
        event = self._event(
            ended_ago=timedelta(minutes=2),
            offset=timedelta(minutes=2),
            status='completed',
        )
        lead = self._checked_in_lead(event)

        self.assertIn(lead.id, self._sweep())

    def test_an_active_event_still_gets_its_thank_you(self):
        # Dropping the filter must not cost the case that already worked: an
        # event whose thank-you fires before anything marks it completed.
        event = self._event(
            ended_ago=timedelta(minutes=2),
            offset=timedelta(minutes=2),
        )
        lead = self._checked_in_lead(event)

        self.assertIn(lead.id, self._sweep())

    def test_auto_completion_between_end_and_trigger_does_not_lose_the_send(self):
        """The real sequence, with the real auto-completer rather than a stand-in.

        An event that ended yesterday with a next-day thank-you is the case that
        could never work: by the time the offset elapses, end_date is in the past
        and the first person to open the events list has already flipped it.
        """
        from apps.events.services.event_lifecycle import (
            auto_complete_past_events_for_workspace,
        )

        event = self._event(
            ended_ago=timedelta(days=1),
            offset=timedelta(days=1),
        )
        lead = self._checked_in_lead(event)

        flipped = auto_complete_past_events_for_workspace(self.workspace.id)
        event.refresh_from_db()
        self.assertEqual(flipped, 1)
        self.assertEqual(event.status, 'completed')

        self.assertIn(lead.id, self._sweep())

    def test_an_event_that_has_not_ended_is_still_left_alone(self):
        # end_datetime__lte=now is the gate that replaced the status filter, so
        # it has to actually hold.
        now = timezone.now()
        starts_at = now + timedelta(hours=1)
        ends_at = now + timedelta(hours=3)
        event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Upcoming',
            start_date=starts_at.date(), start_time=starts_at.time(),
            end_date=ends_at.date(), end_time=ends_at.time(),
            whatsapp_thankyou_enabled=True,
            whatsapp_thankyou_offset=timedelta(minutes=2),
        )
        lead = self._checked_in_lead(event)

        self.assertNotIn(lead.id, self._sweep())

    def test_an_event_with_the_toggle_off_is_left_alone(self):
        event = self._event(
            ended_ago=timedelta(minutes=2),
            offset=timedelta(minutes=2),
            status='completed',
        )
        event.whatsapp_thankyou_enabled = False
        event.save(update_fields=['whatsapp_thankyou_enabled'])
        lead = self._checked_in_lead(event)

        self.assertNotIn(lead.id, self._sweep())

    def test_someone_who_never_checked_in_is_not_thanked(self):
        event = self._event(
            ended_ago=timedelta(minutes=2),
            offset=timedelta(minutes=2),
            status='completed',
        )
        lead = Lead.objects.create(
            workspace=self.workspace, event=event,
            person=Person.objects.create(
                full_name='NoShow', primary_phone='919000000010',
            ),
            first_name='NoShow', phone='919000000010',
            status='qualified', source='manual',
        )

        self.assertNotIn(lead.id, self._sweep())

    def test_someone_who_opted_out_is_not_thanked(self):
        event = self._event(
            ended_ago=timedelta(minutes=2),
            offset=timedelta(minutes=2),
            status='completed',
        )
        lead = self._checked_in_lead(event)
        lead.whatsapp_opt_out = True
        lead.save(update_fields=['whatsapp_opt_out'])

        self.assertNotIn(lead.id, self._sweep())

    def test_an_event_outside_the_lookback_window_is_not_resent(self):
        # The window, not the status, is what stops an old event being swept
        # again on every tick forever.
        event = self._event(
            ended_ago=timedelta(hours=6),
            offset=timedelta(minutes=2),
            status='completed',
        )
        lead = self._checked_in_lead(event)

        self.assertNotIn(lead.id, self._sweep())
