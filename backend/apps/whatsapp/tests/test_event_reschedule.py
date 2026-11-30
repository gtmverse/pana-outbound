"""A postponed event must take its scheduled sends with it.

An event-anchored step — "two hours before the doors open" — has its send time
worked out once, when the enrolment reaches the step, and written to
`next_send_at`. Nothing read the event again. So moving the event by a week left
every already-scheduled reminder pointing at the old date: firing eight days
early, or after an event that had not happened yet.

Only event-anchored steps move. "Send the confirmation an hour after they
register" has nothing to do with the event date.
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
from apps.whatsapp.services.reschedule import reschedule_event_enrollments
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


class RescheduleTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='resched@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Resched WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        self.starts_at = timezone.now() + timedelta(days=30)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Movable Event',
            start_date=self.starts_at.date(), start_time=self.starts_at.time(),
            end_date=self.starts_at.date(), end_time=self.starts_at.time(),
            timezone='UTC',
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='C',
            trigger_type='form_submitted', status='active',
        )

    def _step(self, order, *, anchor, hours=2, template='pre_event_reminder'):
        return WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=order,
            template_type=template, delay_hours=hours, delay_anchor=anchor,
        )

    def _enrol(self, step, *, status='active', next_send_at=None):
        phone = f'9190004{step.step_order:05d}'
        lead = Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name='P', primary_phone=phone),
            first_name='P', phone=phone, source='manual',
        )
        return WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=lead,
            current_step_order=step.step_order, status=status,
            next_send_at=(
                next_send_at
                if next_send_at is not None
                else self.event.start_datetime - timedelta(hours=2)
            ),
        )

    def _move_event(self, **delta):
        new_start = self.starts_at + timedelta(**delta)
        self.event.start_date = new_start.date()
        self.event.start_time = new_start.time()
        self.event.end_date = new_start.date()
        self.event.end_time = new_start.time()
        self.event.save()
        self.event.refresh_from_db()
        return new_start

    # ── the fix ───────────────────────────────────────────────────────────

    def test_a_postponed_event_moves_its_reminder(self):
        step = self._step(1, anchor='before_event_start')
        enrollment = self._enrol(step)
        old = enrollment.next_send_at

        self._move_event(days=7)
        reschedule_event_enrollments(self.event)

        enrollment.refresh_from_db()
        self.assertNotEqual(enrollment.next_send_at, old)
        expected = self.event.start_datetime - timedelta(hours=2)
        self.assertLess(
            abs((enrollment.next_send_at - expected).total_seconds()), 60,
        )

    def test_an_event_brought_forward_moves_too(self):
        step = self._step(1, anchor='before_event_start')
        enrollment = self._enrol(step)

        self._move_event(days=-20)
        reschedule_event_enrollments(self.event)

        enrollment.refresh_from_db()
        expected = self.event.start_datetime - timedelta(hours=2)
        self.assertLess(
            abs((enrollment.next_send_at - expected).total_seconds()), 60,
        )

    def test_an_after_event_end_step_follows_the_end_date(self):
        step = self._step(1, anchor='after_event_end', template='post_event_thank_you')
        enrollment = self._enrol(step)

        self._move_event(days=7)
        reschedule_event_enrollments(self.event)

        enrollment.refresh_from_db()
        expected = self.event.end_datetime + timedelta(hours=2)
        self.assertLess(
            abs((enrollment.next_send_at - expected).total_seconds()), 60,
        )

    # ── what must not move ────────────────────────────────────────────────

    def test_a_previous_step_delay_is_left_alone(self):
        # "An hour after they register" has nothing to do with the event date.
        step = self._step(1, anchor='previous_step')
        fixed = timezone.now() + timedelta(hours=5)
        enrollment = self._enrol(step, next_send_at=fixed)

        self._move_event(days=7)
        reschedule_event_enrollments(self.event)

        enrollment.refresh_from_db()
        self.assertEqual(
            enrollment.next_send_at.replace(microsecond=0),
            fixed.replace(microsecond=0),
        )

    def test_a_completed_enrolment_is_not_revived(self):
        step = self._step(1, anchor='before_event_start')
        enrollment = self._enrol(step, status='completed')
        old = enrollment.next_send_at

        self._move_event(days=7)
        reschedule_event_enrollments(self.event)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.next_send_at, old)

    def test_someone_waiting_on_an_rsvp_is_not_scheduled(self):
        # waiting_for_condition has no next_send_at; the RSVP releases it.
        step = self._step(1, anchor='before_event_start')
        enrollment = self._enrol(step, status='waiting_for_condition')
        WhatsAppCampaignEnrollment.objects.filter(pk=enrollment.pk).update(
            next_send_at=None,
        )

        self._move_event(days=7)
        reschedule_event_enrollments(self.event)

        enrollment.refresh_from_db()
        self.assertIsNone(enrollment.next_send_at)

    def test_an_unsubscribed_person_is_not_rescheduled(self):
        step = self._step(1, anchor='before_event_start')
        enrollment = self._enrol(step, status='unsubscribed')
        old = enrollment.next_send_at

        self._move_event(days=7)
        reschedule_event_enrollments(self.event)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.next_send_at, old)

    def test_another_events_enrolments_are_untouched(self):
        other_event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Other',
            start_date=self.starts_at.date(), start_time=self.starts_at.time(),
            timezone='UTC',
        )
        other_campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=other_event, name='Other C',
            trigger_type='form_submitted', status='active',
        )
        other_step = WhatsAppCampaignStep.objects.create(
            campaign=other_campaign, step_order=1,
            template_type='pre_event_reminder',
            delay_hours=2, delay_anchor='before_event_start',
        )
        lead = Lead.objects.create(
            workspace=self.workspace, event=other_event,
            person=Person.objects.create(full_name='O', primary_phone='919000049999'),
            first_name='O', phone='919000049999', source='manual',
        )
        fixed = timezone.now() + timedelta(days=3)
        other_enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=other_campaign, lead=lead,
            current_step_order=other_step.step_order,
            status='active', next_send_at=fixed,
        )

        self._move_event(days=7)
        reschedule_event_enrollments(self.event)

        other_enrollment.refresh_from_db()
        self.assertEqual(
            other_enrollment.next_send_at.replace(microsecond=0),
            fixed.replace(microsecond=0),
        )

    def test_calling_it_twice_changes_nothing_the_second_time(self):
        step = self._step(1, anchor='before_event_start')
        self._enrol(step)

        # The save hook fires inline under CELERY_TASK_ALWAYS_EAGER, so without
        # holding it back the first explicit call would already have nothing to
        # do — which is the save hook working, not this function failing.
        with patch(
            'apps.whatsapp.tasks.reschedule_event_whatsapp_sends.delay'
        ):
            self._move_event(days=7)

        self.assertGreater(reschedule_event_enrollments(self.event), 0)
        self.assertEqual(reschedule_event_enrollments(self.event), 0)

    def test_the_save_hook_reschedules_end_to_end(self):
        """No explicit call: editing the event is enough.

        Runs inline here because local settings put Celery in eager mode, which
        is exactly the path a worker takes in production.
        """
        step = self._step(1, anchor='before_event_start')
        enrollment = self._enrol(step)
        old = enrollment.next_send_at

        self._move_event(days=7)

        enrollment.refresh_from_db()
        self.assertNotEqual(enrollment.next_send_at, old)
        expected = self.event.start_datetime - timedelta(hours=2)
        self.assertLess(
            abs((enrollment.next_send_at - expected).total_seconds()), 60,
        )


class SaveHookTest(TestCase):
    """Editing the event is what triggers it."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='savehook@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='SaveHook WS')
        self.starts_at = timezone.now() + timedelta(days=30)

    def _event(self):
        return Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Hooked',
            start_date=self.starts_at.date(), start_time=self.starts_at.time(),
            timezone='UTC',
        )

    def test_creating_an_event_does_not_queue_a_reschedule(self):
        # Nothing is scheduled against an event that does not exist yet.
        with patch(
            'apps.whatsapp.tasks.reschedule_event_whatsapp_sends.delay'
        ) as task:
            self._event()
        task.assert_not_called()

    def test_changing_the_date_queues_a_reschedule(self):
        event = self._event()
        event = Event.objects.get(pk=event.pk)

        with patch(
            'apps.whatsapp.tasks.reschedule_event_whatsapp_sends.delay'
        ) as task:
            event.start_date = (self.starts_at + timedelta(days=7)).date()
            event.save()

        task.assert_called_once()

    def test_changing_the_name_does_not_queue_one(self):
        event = self._event()
        event = Event.objects.get(pk=event.pk)

        with patch(
            'apps.whatsapp.tasks.reschedule_event_whatsapp_sends.delay'
        ) as task:
            event.name = 'Renamed'
            event.save()

        task.assert_not_called()

    def test_changing_the_timezone_queues_one(self):
        # Same wall-clock time in another zone is a different instant.
        event = self._event()
        event = Event.objects.get(pk=event.pk)

        with patch(
            'apps.whatsapp.tasks.reschedule_event_whatsapp_sends.delay'
        ) as task:
            event.timezone = 'Asia/Kolkata'
            event.save()

        task.assert_called_once()

    def test_a_failure_to_queue_does_not_break_saving_the_event(self):
        # Editing an event must not fail because Celery is unreachable.
        event = self._event()
        event = Event.objects.get(pk=event.pk)

        with patch(
            'apps.whatsapp.tasks.reschedule_event_whatsapp_sends.delay',
            side_effect=RuntimeError('broker down'),
        ):
            event.start_date = (self.starts_at + timedelta(days=3)).date()
            event.save()

        event.refresh_from_db()
        self.assertEqual(
            event.start_date, (self.starts_at + timedelta(days=3)).date(),
        )
