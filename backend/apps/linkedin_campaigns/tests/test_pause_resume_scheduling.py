"""Pausing and resuming a LinkedIn campaign.

Pausing must stop dispatching and touch nothing else: every lead keeps its exact
position in the tree, its history and the plan it had when the campaign stopped.

Resuming is where the damage used to be. `next_send_at` keeps aging while a
campaign is paused, so flipping the status back on its own made the entire backlog
due at once and the next beat tick fired it back to back until the accounts hit
their daily caps. Resume now replans the backlog through the progressive
scheduler, so the work is spread across the send window and across days again —
without moving a single lead's position in the sequence.
"""

import datetime as dt
import zoneinfo

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInEnrollmentStatus,
    LinkedInSendLog,
    LinkedInSendLogStatus,
    LinkedInSequence,
    LinkedInSequenceEnrollment,
    LinkedInSequenceStatus,
    LinkedInSequenceStep,
    LinkedInSequenceTriggerType,
    LinkedInStepExecution,
    LinkedInStepExecutionStatus,
)
from apps.linkedin_campaigns.services.enrollment import (
    apply_sequence_status_transition,
    pause_sequence,
    resume_sequence,
)
from apps.linkedin_campaigns.tasks import (
    process_due_linkedin_sequence_enrollments,
    send_linkedin_sequence_step_task,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

UTC = zoneinfo.ZoneInfo('UTC')

#: A Monday, so the default Mon–Fri weekday rules are satisfied without the test
#: having to care what day it really is.
MONDAY = dt.date(2026, 3, 2)

#: Distinguishes "no slot at all" from "caller did not specify one".
_UNSET = object()


def _at(day: dt.date, hour: int, minute: int = 0) -> dt.datetime:
    return dt.datetime(day.year, day.month, day.day, hour, minute, tzinfo=UTC)


class PauseResumeBase(TestCase):
    """A campaign with two sending accounts and a 09:00–17:00 Mon–Fri window."""

    def setUp(self):
        self.workspace = Workspace.objects.create(name='Pause WS')
        self.account_a = self._connection('acc_pause_a', 'sender_a', is_default=True)
        self.account_b = self._connection('acc_pause_b', 'sender_b')
        self.sequence = self._sequence('Pause Campaign')
        self.invite_step = LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            action_type='connection_request',
            message_text='Hi {first_name}',
        )
        self.message_step = LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            step_order=2,
            action_type='direct_message',
            message_text='Following up',
        )
        self.invite_step.next_step_yes = self.message_step
        self.invite_step.save(update_fields=['next_step_yes'])
        self._lead_seq = 0

    # ── fixtures ────────────────────────────────────────────────────────────
    def _connection(self, account_id, username, *, is_default=False, **limits):
        return LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id=account_id,
            linkedin_username=username,
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=is_default,
            connection_request_daily_limit=limits.get('connection_request_daily_limit', 10),
            message_daily_limit=limits.get('message_daily_limit', 10),
            inmail_daily_limit=limits.get('inmail_daily_limit', 10),
        )

    def _sequence(self, name, *, status=LinkedInSequenceStatus.ACTIVE, connection=None):
        return LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=connection or self.account_a,
            name=name,
            status=status,
            # Manual entry so creating a lead does not auto-enroll it through the
            # lead-created trigger and duplicate the rows these tests set up.
            trigger_type=LinkedInSequenceTriggerType.MANUAL_ENROLLMENT,
            send_window_start=dt.time(9, 0),
            send_window_end=dt.time(17, 0),
            send_weekdays=[0, 1, 2, 3, 4],
            timezone='UTC',
        )

    def _lead(self):
        self._lead_seq += 1
        email = f'pause_lead_{self._lead_seq}@x.com'
        return Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email=email, full_name=f'Pause Lead {self._lead_seq}'),
            email=email,
            first_name=f'Lead{self._lead_seq}',
            linkedin_url=f'https://linkedin.com/in/pause-lead-{self._lead_seq}',
            consent_given=True,
        )

    def _enroll(
        self,
        *,
        connection=None,
        step=None,
        status=LinkedInEnrollmentStatus.ACTIVE,
        next_send_at=_UNSET,
        sequence=None,
    ):
        step = step or self.invite_step
        if next_send_at is _UNSET:
            next_send_at = timezone.now() - dt.timedelta(hours=3)
        return LinkedInSequenceEnrollment.objects.create(
            sequence=sequence or self.sequence,
            lead=self._lead(),
            sender_connection=connection or self.account_a,
            status=status,
            current_step=step,
            current_step_order=step.step_order,
            next_send_at=next_send_at,
        )

    def _overdue_batch(self, count, **kwargs):
        """`count` enrollments that all came due while the campaign was paused."""
        kwargs.setdefault('next_send_at', timezone.now() - dt.timedelta(days=2))
        return [self._enroll(**kwargs) for _ in range(count)]

    # ── assertions ──────────────────────────────────────────────────────────
    def _slots_by_day(self, enrollments):
        counts = {}
        for enr in enrollments:
            enr.refresh_from_db()
            counts[enr.next_send_at.astimezone(UTC).date()] = counts.get(
                enr.next_send_at.astimezone(UTC).date(), 0
            ) + 1
        return counts

    def assertNoBurst(self, enrollments):
        """No two leads on the same account may share a scheduled second."""
        seen = {}
        for enr in enrollments:
            enr.refresh_from_db()
            key = (enr.sender_connection_id, enr.next_send_at)
            seen[key] = seen.get(key, 0) + 1
        collisions = {k: n for k, n in seen.items() if n > 1}
        self.assertEqual(collisions, {}, f'enrollments share a slot: {collisions}')


class CampaignPauseTests(PauseResumeBase):
    def test_paused_campaign_dispatches_nothing(self):
        enrollments = self._overdue_batch(5)
        pause_sequence(self.sequence)

        self.assertEqual(process_due_linkedin_sequence_enrollments(), {'processed': 0})
        for enr in enrollments:
            enr.refresh_from_db()
            self.assertFalse(enr.is_processing)

    def test_pause_leaves_progress_history_and_schedule_untouched(self):
        enrollment = self._enroll(step=self.message_step)
        execution = LinkedInStepExecution.objects.create(
            workspace=self.workspace,
            sequence=self.sequence,
            enrollment=enrollment,
            step=self.invite_step,
            sender_connection=self.account_a,
            status=LinkedInStepExecutionStatus.SUCCESS,
            attempt_number=1,
            completed_at=timezone.now(),
        )
        scheduled = LinkedInStepExecution.objects.create(
            workspace=self.workspace,
            sequence=self.sequence,
            enrollment=enrollment,
            step=self.message_step,
            sender_connection=self.account_a,
            status=LinkedInStepExecutionStatus.SCHEDULED,
            attempt_number=1,
            scheduled_at=enrollment.next_send_at,
        )
        before = {
            'current_step_id': enrollment.current_step_id,
            'current_step_order': enrollment.current_step_order,
            'status': enrollment.status,
            'next_send_at': enrollment.next_send_at,
            'last_sent_at': enrollment.last_sent_at,
            'completed_at': enrollment.completed_at,
        }

        pause_sequence(self.sequence)

        enrollment.refresh_from_db()
        for field, value in before.items():
            self.assertEqual(getattr(enrollment, field), value, field)

        execution.refresh_from_db()
        scheduled.refresh_from_db()
        self.assertEqual(execution.status, LinkedInStepExecutionStatus.SUCCESS)
        # Pause is not cancellation: the open row stays open and keeps its slot.
        self.assertEqual(scheduled.status, LinkedInStepExecutionStatus.SCHEDULED)
        self.assertEqual(scheduled.scheduled_at, before['next_send_at'])

    def test_task_queued_before_pause_no_ops_and_releases_the_lock(self):
        enrollment = self._enroll()
        # Exactly the state the dispatcher leaves behind just before a pause lands.
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(is_processing=True)
        pause_sequence(self.sequence)

        result = send_linkedin_sequence_step_task.apply(args=[str(enrollment.id)]).get()

        self.assertEqual(result, {'skipped': True, 'reason': 'not_active'})
        enrollment.refresh_from_db()
        self.assertFalse(enrollment.is_processing)
        self.assertEqual(enrollment.current_step_id, self.invite_step.id)
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.ACTIVE)


class CampaignResumeSchedulingTests(PauseResumeBase):
    def test_resume_after_an_hour_does_not_burst(self):
        enrollments = self._overdue_batch(
            12, next_send_at=timezone.now() - dt.timedelta(hours=1)
        )
        pause_sequence(self.sequence)

        resume_sequence(self.sequence, base_datetime=_at(MONDAY, 9))

        self.assertNoBurst(enrollments)
        for enr in enrollments:
            enr.refresh_from_db()
            self.assertGreaterEqual(enr.next_send_at, _at(MONDAY, 9))

    def test_resume_after_six_hours_spreads_across_the_window(self):
        enrollments = self._overdue_batch(
            8, next_send_at=timezone.now() - dt.timedelta(hours=6)
        )
        pause_sequence(self.sequence)

        resume_sequence(self.sequence, base_datetime=_at(MONDAY, 9))

        self.assertNoBurst(enrollments)
        slots = sorted(e.next_send_at for e in LinkedInSequenceEnrollment.objects.all())
        # Eight leads on one account with a 10/day cap fit in one window, spread
        # across it rather than bunched at the opening minute.
        self.assertGreater((slots[-1] - slots[0]).total_seconds(), 3600)

    def test_resume_after_two_days_distributes_across_future_days(self):
        # 50 leads, round-robined over two accounts capped at 10 invites/day each.
        enrollments = []
        for i in range(50):
            enrollments.append(
                self._enroll(
                    connection=self.account_a if i % 2 == 0 else self.account_b,
                    next_send_at=timezone.now() - dt.timedelta(days=2),
                )
            )
        pause_sequence(self.sequence)

        resume_sequence(self.sequence, base_datetime=_at(MONDAY, 9))

        by_day = self._slots_by_day(enrollments)
        self.assertEqual(by_day.get(MONDAY), 20)
        self.assertEqual(by_day.get(MONDAY + dt.timedelta(days=1)), 20)
        self.assertEqual(by_day.get(MONDAY + dt.timedelta(days=2)), 10)
        self.assertNoBurst(enrollments)

    def test_resume_outside_the_window_spreads_through_the_next_window(self):
        enrollments = self._overdue_batch(6)
        pause_sequence(self.sequence)

        # 20:00 — after the window closed.
        resume_sequence(self.sequence, base_datetime=_at(MONDAY, 20))

        tuesday = MONDAY + dt.timedelta(days=1)
        self.assertEqual(self._slots_by_day(enrollments), {tuesday: 6})
        slots = sorted(e.next_send_at for e in LinkedInSequenceEnrollment.objects.all())
        self.assertEqual(slots[0], _at(tuesday, 9))
        # Not all stacked on the window opening.
        self.assertGreater((slots[-1] - slots[0]).total_seconds(), 3600)

    def test_resume_on_a_non_working_day_moves_to_the_next_valid_day(self):
        enrollments = self._overdue_batch(6)
        pause_sequence(self.sequence)

        saturday = MONDAY + dt.timedelta(days=5)
        resume_sequence(self.sequence, base_datetime=_at(saturday, 10))

        next_monday = MONDAY + dt.timedelta(days=7)
        self.assertEqual(self._slots_by_day(enrollments), {next_monday: 6})

    def test_account_daily_limit_caps_each_day(self):
        small = self._connection('acc_small', 'small_sender', connection_request_daily_limit=5)
        enrollments = self._overdue_batch(12, connection=small)
        pause_sequence(self.sequence)

        resume_sequence(self.sequence, base_datetime=_at(MONDAY, 9))

        self.assertEqual(
            self._slots_by_day(enrollments),
            {
                MONDAY: 5,
                MONDAY + dt.timedelta(days=1): 5,
                MONDAY + dt.timedelta(days=2): 2,
            },
        )

    def test_each_action_type_is_planned_against_its_own_limit(self):
        account = self._connection(
            'acc_split', 'split_sender',
            connection_request_daily_limit=10,
            message_daily_limit=2,
        )
        invites = self._overdue_batch(4, connection=account, step=self.invite_step)
        messages = self._overdue_batch(4, connection=account, step=self.message_step)
        pause_sequence(self.sequence)

        resume_sequence(self.sequence, base_datetime=_at(MONDAY, 9))

        # Invites: 10/day, so all four fit on day one.
        self.assertEqual(self._slots_by_day(invites), {MONDAY: 4})
        # Direct messages: 2/day on the same account, so they spill over two days.
        self.assertEqual(
            self._slots_by_day(messages),
            {MONDAY: 2, MONDAY + dt.timedelta(days=1): 2},
        )

    def test_capacity_booked_by_another_live_campaign_is_respected(self):
        account = self._connection('acc_shared', 'shared_sender', connection_request_daily_limit=10)
        other = self._sequence('Other Live Campaign', connection=account)
        other_step = LinkedInSequenceStep.objects.create(
            sequence=other, step_order=1, action_type='connection_request',
        )
        for _ in range(8):
            self._enroll(
                sequence=other,
                connection=account,
                step=other_step,
                next_send_at=_at(MONDAY, 10),
            )

        enrollments = self._overdue_batch(6, connection=account)
        pause_sequence(self.sequence)

        resume_sequence(self.sequence, base_datetime=_at(MONDAY, 9))

        # The other campaign already holds 8 of this account's 10 invites for Monday.
        by_day = self._slots_by_day(enrollments)
        self.assertEqual(by_day.get(MONDAY), 2)
        self.assertEqual(by_day.get(MONDAY + dt.timedelta(days=1)), 4)

    def test_campaign_daily_limit_is_not_the_scheduling_divisor(self):
        """Plan capacity comes from the account, not `sequence.daily_limit`.

        The campaign-level cap is enforced at send time by
        `atomic_increment_sequence_send_count`; the scheduler deliberately sizes
        days off the account's per-action cap, since a LinkedIn account's limit is
        global and shared across every campaign sending through it.
        """
        account = self._connection('acc_camp', 'camp_sender', connection_request_daily_limit=4)
        self.sequence.daily_limit = 100
        self.sequence.save(update_fields=['daily_limit'])
        enrollments = self._overdue_batch(8, connection=account)
        pause_sequence(self.sequence)

        resume_sequence(self.sequence, base_datetime=_at(MONDAY, 9))

        self.assertEqual(
            self._slots_by_day(enrollments),
            {MONDAY: 4, MONDAY + dt.timedelta(days=1): 4},
        )

    def test_every_dispatchable_status_is_rescheduled(self):
        stale = timezone.now() - dt.timedelta(days=2)
        mid_flight = {
            status: self._enroll(status=status, next_send_at=stale)
            for status in (
                LinkedInEnrollmentStatus.WAITING,
                LinkedInEnrollmentStatus.CONNECTION_SENT,
                LinkedInEnrollmentStatus.CONNECTED,
                LinkedInEnrollmentStatus.MESSAGE_SENT,
            )
        }
        pause_sequence(self.sequence)

        resume_sequence(self.sequence, base_datetime=_at(MONDAY, 9))

        for status, enr in mid_flight.items():
            enr.refresh_from_db()
            self.assertGreaterEqual(enr.next_send_at, _at(MONDAY, 9), status)
            self.assertEqual(enr.status, status, 'resume must not rewrite lifecycle status')

    def test_completed_enrollments_are_left_alone(self):
        completed = self._enroll(status=LinkedInEnrollmentStatus.COMPLETED, next_send_at=None)
        completed.completed_at = timezone.now()
        completed.save(update_fields=['completed_at'])
        replied = self._enroll(status=LinkedInEnrollmentStatus.REPLIED, next_send_at=None)
        removed = self._enroll(status=LinkedInEnrollmentStatus.REMOVED, next_send_at=None)
        self._overdue_batch(3)
        pause_sequence(self.sequence)

        resume_sequence(self.sequence, base_datetime=_at(MONDAY, 9))

        for enr in (completed, replied, removed):
            enr.refresh_from_db()
            self.assertIsNone(enr.next_send_at, enr.status)

    def test_resume_preserves_position_and_history(self):
        enrollment = self._enroll(
            step=self.message_step,
            next_send_at=timezone.now() - dt.timedelta(days=2),
        )
        enrollment.last_sent_at = timezone.now() - dt.timedelta(days=3)
        enrollment.save(update_fields=['last_sent_at'])

        done = LinkedInStepExecution.objects.create(
            workspace=self.workspace,
            sequence=self.sequence,
            enrollment=enrollment,
            step=self.invite_step,
            sender_connection=self.account_a,
            status=LinkedInStepExecutionStatus.SUCCESS,
            attempt_number=1,
            scheduled_at=timezone.now() - dt.timedelta(days=3),
            completed_at=timezone.now() - dt.timedelta(days=3),
        )
        log = LinkedInSendLog.objects.create(
            workspace=self.workspace,
            lead=enrollment.lead,
            recipient_linkedin_url=enrollment.lead.linkedin_url,
            sequence_enrollment=enrollment,
            sequence_step=self.invite_step,
            sender_connection=self.account_a,
            status=LinkedInSendLogStatus.SENT,
            sent_at=timezone.now() - dt.timedelta(days=3),
        )
        done_before = (done.status, done.scheduled_at, done.completed_at, done.sender_connection_id)
        log_before = (log.status, log.sent_at, log.sequence_step_id, log.sender_connection_id)
        before = (
            enrollment.current_step_id,
            enrollment.current_step_order,
            enrollment.status,
            enrollment.last_sent_at,
            enrollment.completed_at,
        )
        pause_sequence(self.sequence)

        resume_sequence(self.sequence, base_datetime=_at(MONDAY, 9))

        enrollment.refresh_from_db()
        self.assertEqual(
            (
                enrollment.current_step_id,
                enrollment.current_step_order,
                enrollment.status,
                enrollment.last_sent_at,
                enrollment.completed_at,
            ),
            before,
        )
        done.refresh_from_db()
        log.refresh_from_db()
        self.assertEqual(
            (done.status, done.scheduled_at, done.completed_at, done.sender_connection_id),
            done_before,
        )
        self.assertEqual(
            (log.status, log.sent_at, log.sequence_step_id, log.sender_connection_id),
            log_before,
        )

    def test_open_scheduled_execution_is_updated_in_place(self):
        enrollment = self._enroll(next_send_at=timezone.now() - dt.timedelta(days=2))
        scheduled = LinkedInStepExecution.objects.create(
            workspace=self.workspace,
            sequence=self.sequence,
            enrollment=enrollment,
            step=self.invite_step,
            sender_connection=self.account_a,
            status=LinkedInStepExecutionStatus.SCHEDULED,
            attempt_number=1,
            scheduled_at=enrollment.next_send_at,
        )
        pause_sequence(self.sequence)

        resume_sequence(self.sequence, base_datetime=_at(MONDAY, 9))

        enrollment.refresh_from_db()
        scheduled.refresh_from_db()
        self.assertEqual(scheduled.scheduled_at, enrollment.next_send_at)
        self.assertEqual(scheduled.attempt_number, 1)
        self.assertEqual(scheduled.status, LinkedInStepExecutionStatus.SCHEDULED)
        # Replanning is not a new attempt.
        self.assertEqual(
            LinkedInStepExecution.objects.filter(enrollment=enrollment, step=self.invite_step).count(),
            1,
        )

    def test_no_group_of_enrollments_shares_a_slot(self):
        enrollments = self._overdue_batch(20)
        pause_sequence(self.sequence)

        resume_sequence(self.sequence, base_datetime=_at(MONDAY, 9))

        self.assertNoBurst(enrollments)
        self.assertEqual(
            len({e.next_send_at for e in LinkedInSequenceEnrollment.objects.all()}),
            20,
        )


class PauseResumeEntryPointTests(PauseResumeBase):
    """Both the dedicated endpoints and a plain status PATCH must replan."""

    def setUp(self):
        super().setUp()
        self.api = APIClient()
        self.user = get_user_model().objects.create_user(
            email='pause-resume@test.com',
            password='secretpassword123',
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.api.force_authenticate(user=self.user)
        # An always-open window, so the assertions do not depend on the wall clock.
        self.sequence.send_window_start = dt.time(0, 0)
        self.sequence.send_window_end = dt.time(23, 59)
        self.sequence.send_weekdays = [0, 1, 2, 3, 4, 5, 6]
        self.sequence.save(update_fields=['send_window_start', 'send_window_end', 'send_weekdays'])
        self.url = f'/api/v1/{self.workspace.id}/linkedin-sequences/{self.sequence.id}/'

    def _assert_replanned(self, enrollments):
        now = timezone.now()
        for enr in enrollments:
            enr.refresh_from_db()
            self.assertGreaterEqual(enr.next_send_at, now - dt.timedelta(minutes=1))
        self.assertNoBurst(enrollments)

    def test_dedicated_pause_and_resume_endpoints(self):
        enrollments = self._overdue_batch(8)

        response = self.api.post(f'{self.url}pause/')
        self.assertEqual(response.status_code, 200, response.data)
        self.sequence.refresh_from_db()
        self.assertEqual(self.sequence.status, LinkedInSequenceStatus.PAUSED)
        for enr in enrollments:
            stale = enr.next_send_at
            enr.refresh_from_db()
            self.assertEqual(enr.next_send_at, stale)

        response = self.api.post(f'{self.url}resume/')
        self.assertEqual(response.status_code, 200, response.data)
        self.sequence.refresh_from_db()
        self.assertEqual(self.sequence.status, LinkedInSequenceStatus.ACTIVE)
        self._assert_replanned(enrollments)

    def test_status_patch_runs_the_same_pause_and_resume_logic(self):
        enrollments = self._overdue_batch(8)

        response = self.api.patch(self.url, {'status': 'paused'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.sequence.refresh_from_db()
        self.assertEqual(self.sequence.status, LinkedInSequenceStatus.PAUSED)

        response = self.api.patch(self.url, {'status': 'active'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.sequence.refresh_from_db()
        self.assertEqual(self.sequence.status, LinkedInSequenceStatus.ACTIVE)
        self._assert_replanned(enrollments)

    def test_unrelated_patch_does_not_replan(self):
        enrollments = self._overdue_batch(4)
        before = {e.id: e.next_send_at for e in enrollments}

        response = self.api.patch(self.url, {'name': 'Renamed Campaign'}, format='json')

        self.assertEqual(response.status_code, 200, response.data)
        for enr in enrollments:
            enr.refresh_from_db()
            self.assertEqual(enr.next_send_at, before[enr.id])

    def test_transition_helper_ignores_a_repeated_status(self):
        enrollments = self._overdue_batch(4)
        before = {e.id: e.next_send_at for e in enrollments}

        self.assertIsNone(
            apply_sequence_status_transition(self.sequence, LinkedInSequenceStatus.ACTIVE)
        )

        for enr in enrollments:
            enr.refresh_from_db()
            self.assertEqual(enr.next_send_at, before[enr.id])
