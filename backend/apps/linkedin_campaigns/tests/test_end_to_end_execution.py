"""End-to-end execution of a LinkedIn campaign, and the guarantee underneath it.

One invariant governs everything here: **a lead never performs the same sequence
action twice.** Not when Celery delivers a task twice, not when a worker dies
mid-step and retries, not across a pause and resume, not when the sending account
is swapped underneath the lead, and not when a stale `next_send_at` makes the
dispatcher pick the lead up again.

These tests drive the real entry point — `evaluate_next_sequence_step`, the same
call the Celery task makes — against a fake provider that counts every outbound
call. The assertion is almost always the same: the provider was called exactly
once.
"""

import datetime as dt
from unittest.mock import MagicMock, patch

from django.test import TestCase
from django.utils import timezone

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInEnrollmentStatus,
    LinkedInMessageDirection,
    LinkedInMessageHistory,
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
from apps.linkedin_campaigns.services.enrollment import pause_sequence, resume_sequence
from apps.linkedin_campaigns.services.sender_reassignment import (
    NO_AVAILABLE_SENDER,
    reassign_enrollments_from_sender_account,
    relationship_connection,
)
from apps.linkedin_campaigns.services.sequence_engine import evaluate_next_sequence_step
from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step
from apps.linkedin_campaigns.tasks import send_linkedin_sequence_step_task
from apps.workspaces.models import Workspace

CONNECTED_PROFILE = {'provider_id': 'prov_1', 'network_distance': 'FIRST_DEGREE'}
STRANGER_PROFILE = {'provider_id': 'prov_1', 'network_distance': 2}


class FakeProvider:
    """A Unipile stand-in that counts every outbound call it receives."""

    def __init__(self, profile=None, profile_by_account=None):
        self._profile = profile or STRANGER_PROFILE
        self._profile_by_account = profile_by_account or {}
        self.profiles_asked = []
        self.invitations = []
        self.chats = []
        self.inmails = []

    # ── provider surface ────────────────────────────────────────────────────
    def get_profile(self, account_id, slug):
        self.profiles_asked.append(account_id)
        return dict(self._profile_by_account.get(account_id, self._profile))

    def send_invitation(self, account_id, provider_id, note=None):
        self.invitations.append((account_id, provider_id, note))
        return {'invitation_id': f'inv_{len(self.invitations)}'}

    def start_chat(self, account_id, provider_ids, text, inmail=False, linkedin_api=None):
        record = (account_id, tuple(provider_ids), text)
        if inmail:
            self.inmails.append(record)
        else:
            self.chats.append(record)
        n = len(self.inmails) + len(self.chats)
        return {'chat_id': f'chat_{n}', 'message_id': f'msg_{n}'}

    def get_premium_features(self, account_id):
        return []

    def list_chats(self, *args, **kwargs):
        return []

    def list_messages(self, *args, **kwargs):
        return []

    # ── assertions ──────────────────────────────────────────────────────────
    @property
    def outbound_count(self):
        return len(self.invitations) + len(self.chats) + len(self.inmails)


class ExecutionBase(TestCase):
    """A two-account campaign with an always-open sending window."""

    def setUp(self):
        self.workspace = Workspace.objects.create(name='E2E WS')
        self.account_a = self._connection('acc_a', 'sender_a', is_default=True)
        self.account_b = self._connection('acc_b', 'sender_b')
        self.sequence = self._sequence('E2E Campaign')
        self._lead_seq = 0

    def _connection(self, account_id, username, *, is_default=False, **limits):
        return LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id=account_id,
            linkedin_username=username,
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=is_default,
            connection_request_daily_limit=limits.get('connection_request_daily_limit', 30),
            message_daily_limit=limits.get('message_daily_limit', 30),
            inmail_daily_limit=limits.get('inmail_daily_limit', 30),
            connection_request_note_daily_limit=limits.get('connection_request_note_daily_limit', 3),
        )

    def _sequence(self, name, *, connection=None, pool=None):
        conn = connection or self.account_a
        return LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=conn,
            name=name,
            status=LinkedInSequenceStatus.ACTIVE,
            trigger_type=LinkedInSequenceTriggerType.MANUAL_ENROLLMENT,
            # Always open: these tests assert on execution, not on the clock.
            send_window_start=dt.time(0, 0),
            send_window_end=dt.time(23, 59),
            send_weekdays=[0, 1, 2, 3, 4, 5, 6],
            timezone='UTC',
            sender_pool=[
                {'connection_id': str(c.id), 'weight': 50}
                for c in (pool or [conn])
            ],
        )

    def _step(self, action_type, *, order=1, sequence=None, node_id=None, **kwargs):
        return LinkedInSequenceStep.objects.create(
            sequence=sequence or self.sequence,
            node_id=node_id or f'n{order}',
            step_order=order,
            step_type=kwargs.pop('step_type', 'action'),
            action_type=action_type,
            message_text=kwargs.pop('message_text', 'Hello {first_name}'),
            **kwargs,
        )

    def _lead(self):
        self._lead_seq += 1
        email = f'e2e_lead_{self._lead_seq}@x.com'
        return Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email=email, full_name=f'E2E {self._lead_seq}'),
            email=email,
            first_name=f'Lead{self._lead_seq}',
            linkedin_url=f'https://linkedin.com/in/e2e-lead-{self._lead_seq}',
            consent_given=True,
        )

    def _enroll(self, step, *, connection=None, status=LinkedInEnrollmentStatus.ACTIVE,
                due=True, sequence=None):
        return LinkedInSequenceEnrollment.objects.create(
            sequence=sequence or self.sequence,
            lead=self._lead(),
            sender_connection=connection or self.account_a,
            status=status,
            current_step=step,
            current_step_order=step.step_order,
            next_send_at=(
                timezone.now() - dt.timedelta(minutes=5) if due
                else timezone.now() + dt.timedelta(hours=5)
            ),
        )

    def run_step(self, enrollment, provider):
        """One dispatch, exactly as the Celery task performs it."""
        enrollment.refresh_from_db()
        with patch('apps.linkedin_campaigns.services.sequence_engine.Unipile') as engine_cls, \
                patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as send_cls:
            engine_cls.return_value = provider
            send_cls.return_value = provider
            return evaluate_next_sequence_step(enrollment)

    def send_directly(self, enrollment, provider):
        """The inner send, bypassing the engine — a redelivered task mid-step."""
        enrollment.refresh_from_db()
        with patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as send_cls:
            send_cls.return_value = provider
            return send_linkedin_sequence_step(enrollment)

    def successes(self, enrollment, step):
        return LinkedInStepExecution.objects.filter(
            enrollment=enrollment, step=step, status=LinkedInStepExecutionStatus.SUCCESS,
        ).count()


# ── Part A / J: the whole walk ───────────────────────────────────────────────

class FullSequenceWalkTests(ExecutionBase):
    """Invite → accepted → DM → delay → InMail, node by node."""

    def setUp(self):
        super().setUp()
        self.invite = self._step('connection_request', order=1)
        self.dm = self._step('direct_message', order=2, message_text='Thanks for connecting')
        self.delay = self._step('wait', order=3, step_type='delay', delay_minutes=30)
        self.inmail = self._step('inmail', order=4, message_text='One more thing')
        self.invite.next_step_yes = self.dm
        self.invite.save(update_fields=['next_step_yes'])
        self.dm.next_step_yes = self.delay
        self.dm.save(update_fields=['next_step_yes'])
        self.delay.next_step_yes = self.inmail
        self.delay.save(update_fields=['next_step_yes'])

    def test_a_lead_walks_the_whole_sequence_performing_each_action_once(self):
        enrollment = self._enroll(self.invite)
        provider = FakeProvider(STRANGER_PROFILE)

        # 1. Invitation goes out; the lead parks on the invite node awaiting an answer.
        self.run_step(enrollment, provider)
        enrollment.refresh_from_db()
        self.assertEqual(len(provider.invitations), 1)
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.CONNECTION_SENT)
        self.assertEqual(enrollment.current_step_id, self.invite.id)

        # 2. They accept — the acceptance check advances to the YES branch.
        provider = FakeProvider(CONNECTED_PROFILE)
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(
            next_send_at=timezone.now() - dt.timedelta(minutes=1)
        )
        self.run_step(enrollment, provider)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.CONNECTED)
        self.assertEqual(enrollment.current_step_id, self.dm.id)
        self.assertEqual(provider.outbound_count, 0, 'accepting must not send anything')

        # 3. The direct message.
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(
            next_send_at=timezone.now() - dt.timedelta(minutes=1)
        )
        self.run_step(enrollment, provider)
        enrollment.refresh_from_db()
        self.assertEqual(len(provider.chats), 1)
        self.assertEqual(enrollment.current_step_id, self.delay.id)

        # 4. The delay holds the lead — its 30 minutes are enforced by next_send_at —
        # and then releases it onto the InMail node.
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, self.delay.id)
        self.assertGreater(
            enrollment.next_send_at, timezone.now() + dt.timedelta(minutes=25),
            'the configured delay must be honoured',
        )
        result = self.run_step(enrollment, provider)
        self.assertEqual(result['status'], 'scheduled')
        self.assertEqual(provider.outbound_count, 1, 'nothing sends while the delay runs')

        # 5. Once the delay is up, the engine walks straight on to the InMail in the
        # same dispatch — the node after a delay has no wait of its own — and the
        # sequence ends there.
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(
            wait_until=timezone.now() - dt.timedelta(minutes=1),
            next_send_at=timezone.now() - dt.timedelta(minutes=1),
        )
        self.run_step(enrollment, provider)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, self.inmail.id)
        self.assertEqual(len(provider.inmails), 1)
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.COMPLETED)
        self.assertIsNone(enrollment.next_send_at)

        # Every action recorded exactly once, in both ledgers.
        for step in (self.invite, self.dm, self.inmail):
            self.assertEqual(self.successes(enrollment, step), 1, step.action_type)
            self.assertEqual(
                LinkedInSendLog.objects.filter(
                    sequence_enrollment=enrollment, sequence_step=step,
                    status=LinkedInSendLogStatus.SENT,
                ).count(), 1, step.action_type,
            )
        self.assertEqual(
            LinkedInMessageHistory.objects.filter(
                enrollment=enrollment, direction=LinkedInMessageDirection.OUTBOUND,
            ).count(), 2, 'one DM and one InMail',
        )

    def test_an_already_connected_lead_skips_the_invite_and_takes_the_yes_branch(self):
        enrollment = self._enroll(self.invite)
        provider = FakeProvider(CONNECTED_PROFILE)

        result = self.run_step(enrollment, provider)

        self.assertEqual(result['reason'], 'already_connected')
        self.assertEqual(len(provider.invitations), 0)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, self.dm.id)
        # No invented success row for an invitation that was never sent.
        self.assertEqual(self.successes(enrollment, self.invite), 0)


class ConditionBranchTests(ExecutionBase):
    """A condition node picks YES, NO, or neither."""

    def setUp(self):
        super().setUp()
        self.check = self._step('check_connection', order=1, step_type='condition',
                                condition_type='is_connected')
        self.yes_dm = self._step('direct_message', order=2, message_text='Good to be connected')
        self.no_invite = self._step('connection_request', order=3, message_text='Lets connect')
        self.check.next_step_yes = self.yes_dm
        self.check.next_step_no = self.no_invite
        self.check.save(update_fields=['next_step_yes', 'next_step_no'])

    def test_yes_branch_when_connected(self):
        enrollment = self._enroll(self.check)
        provider = FakeProvider(CONNECTED_PROFILE)

        result = self.run_step(enrollment, provider)

        self.assertEqual(result, {'status': 'evaluated_condition', 'result': True})
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, self.yes_dm.id)

    def test_no_branch_when_not_connected(self):
        enrollment = self._enroll(self.check)
        provider = FakeProvider(STRANGER_PROFILE)

        result = self.run_step(enrollment, provider)

        self.assertEqual(result, {'status': 'evaluated_condition', 'result': False})
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, self.no_invite.id)

    def test_unknown_state_takes_no_branch_at_all(self):
        """A provider failure must never be read as "not connected"."""
        from apps.linkedin_campaigns.services.unipile_client import UnipileError

        enrollment = self._enroll(self.check)
        provider = FakeProvider()
        provider.get_profile = MagicMock(side_effect=UnipileError(503, 'upstream down'))

        result = self.run_step(enrollment, provider)

        self.assertEqual(result['status'], 'deferred')
        self.assertEqual(result['state'], 'unknown')
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, self.check.id, 'must hold position')
        self.assertGreater(enrollment.next_send_at, timezone.now())

    def test_the_condition_node_closes_its_own_task_row(self):
        enrollment = self._enroll(self.check)
        LinkedInStepExecution.objects.create(
            workspace=self.workspace, sequence=self.sequence, enrollment=enrollment,
            step=self.check, sender_connection=self.account_a,
            status=LinkedInStepExecutionStatus.SCHEDULED, attempt_number=1,
        )

        self.run_step(enrollment, FakeProvider(CONNECTED_PROFILE))

        self.assertEqual(self.successes(enrollment, self.check), 1)
        self.assertEqual(
            LinkedInStepExecution.objects.filter(
                enrollment=enrollment, step=self.check,
                status=LinkedInStepExecutionStatus.SCHEDULED,
            ).count(), 0, 'no row left hanging as Pending',
        )


# ── Parts B, C, D, T: duplicate execution ────────────────────────────────────

class DuplicateExecutionTests(ExecutionBase):
    """The same logical task, executed twice, must reach the provider once."""

    def setUp(self):
        super().setUp()
        self.invite = self._step('connection_request', order=1)
        self.dm = self._step('direct_message', order=2)
        self.inmail = self._step('inmail', order=3)
        self.invite.next_step_yes = self.dm
        self.invite.save(update_fields=['next_step_yes'])
        self.dm.next_step_yes = self.inmail
        self.dm.save(update_fields=['next_step_yes'])

    def test_duplicate_connection_request_sends_one_invitation(self):
        enrollment = self._enroll(self.invite)
        provider = FakeProvider(STRANGER_PROFILE)

        self.run_step(enrollment, provider)
        self.send_directly(enrollment, provider)  # redelivered task, same step

        self.assertEqual(len(provider.invitations), 1)
        self.assertEqual(self.successes(enrollment, self.invite), 1)
        self.assertEqual(
            LinkedInSendLog.objects.filter(
                sequence_enrollment=enrollment, sequence_step=self.invite,
            ).count(), 1,
        )

    def test_duplicate_direct_message_sends_one_message(self):
        enrollment = self._enroll(self.dm)
        provider = FakeProvider(CONNECTED_PROFILE)

        self.run_step(enrollment, provider)
        self.send_directly(enrollment, provider)

        self.assertEqual(len(provider.chats), 1)
        self.assertEqual(self.successes(enrollment, self.dm), 1)
        self.assertEqual(
            LinkedInMessageHistory.objects.filter(enrollment=enrollment, step=self.dm).count(), 1,
        )

    def test_duplicate_inmail_sends_one_inmail(self):
        enrollment = self._enroll(self.inmail)
        provider = FakeProvider(STRANGER_PROFILE)

        self.run_step(enrollment, provider)
        self.send_directly(enrollment, provider)

        self.assertEqual(len(provider.inmails), 1)
        self.assertEqual(self.successes(enrollment, self.inmail), 1)
        self.assertEqual(
            LinkedInMessageHistory.objects.filter(enrollment=enrollment, step=self.inmail).count(), 1,
        )

    def test_two_celery_tasks_for_one_enrollment_act_once(self):
        enrollment = self._enroll(self.dm)
        provider = FakeProvider(CONNECTED_PROFILE)

        with patch('apps.linkedin_campaigns.services.sequence_engine.Unipile') as engine_cls, \
                patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as send_cls:
            engine_cls.return_value = provider
            send_cls.return_value = provider
            send_linkedin_sequence_step_task.apply(args=[str(enrollment.id)]).get()
            send_linkedin_sequence_step_task.apply(args=[str(enrollment.id)]).get()

        self.assertEqual(len(provider.chats), 1)
        self.assertEqual(self.successes(enrollment, self.dm), 1)
        enrollment.refresh_from_db()
        self.assertFalse(enrollment.is_processing, 'the lock must be released')

    def _rewind_to_step(self, enrollment, step):
        """The state a crashed worker leaves: the send happened, the advance did not."""
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(
            current_step=step,
            current_step_order=step.step_order,
            next_send_at=timezone.now() - dt.timedelta(minutes=5),
        )

    def test_a_retry_after_the_send_succeeded_does_not_resend(self):
        """Provider call went through, then the worker died before finishing."""
        enrollment = self._enroll(self.dm)
        provider = FakeProvider(CONNECTED_PROFILE)

        self.run_step(enrollment, provider)
        self._rewind_to_step(enrollment, self.dm)
        result = self.send_directly(enrollment, provider)

        self.assertEqual(len(provider.chats), 1)
        self.assertIn(result['reason'], ('idempotent_duplicate_prevented', 'already_sent'))
        self.assertEqual(self.successes(enrollment, self.dm), 1)

    def test_an_already_sent_step_never_redispatches_forever(self):
        """The duplicate guard has to move the lead on, or the dispatcher loops."""
        enrollment = self._enroll(self.dm)
        provider = FakeProvider(CONNECTED_PROFILE)
        self.run_step(enrollment, provider)

        self._rewind_to_step(enrollment, self.dm)
        self.send_directly(enrollment, provider)

        enrollment.refresh_from_db()
        self.assertEqual(len(provider.chats), 1)
        self.assertNotEqual(
            enrollment.current_step_id, self.dm.id,
            'a duplicate must move the lead off the sent step, not leave it due forever',
        )

    def test_interleaved_workers_send_only_once(self):
        """Two workers reach the provider call for the same step at the same time.

        Reproduced by re-entering the send from inside the provider call: the second
        worker is exactly at the point where the first has not yet recorded anything,
        so every after-the-fact ledger check still reads clean. Only a claim taken
        before the provider call can stop this one.
        """
        enrollment = self._enroll(self.dm)
        provider = FakeProvider(CONNECTED_PROFILE)
        reentered = []

        original_start_chat = provider.start_chat

        def start_chat_and_reenter(*args, **kwargs):
            if not reentered:
                reentered.append(True)
                # A second worker runs the identical task, mid-flight.
                reentered.append(self.send_directly(enrollment, provider))
            return original_start_chat(*args, **kwargs)

        provider.start_chat = start_chat_and_reenter
        self.send_directly(enrollment, provider)

        self.assertEqual(len(provider.chats), 1, 'the same message was sent twice')
        self.assertEqual(self.successes(enrollment, self.dm), 1)
        self.assertEqual(
            LinkedInMessageHistory.objects.filter(enrollment=enrollment, step=self.dm).count(), 1,
        )

    def test_a_successful_step_is_never_executed_again_for_any_action_type(self):
        for step, sender in (
            (self.invite, 'invitations'), (self.dm, 'chats'), (self.inmail, 'inmails'),
        ):
            with self.subTest(action=step.action_type):
                enrollment = self._enroll(step)
                provider = FakeProvider(CONNECTED_PROFILE)
                self.run_step(enrollment, provider)
                before = len(getattr(provider, sender))

                for _ in range(3):
                    self.send_directly(enrollment, provider)

                self.assertEqual(len(getattr(provider, sender)), before)
                self.assertLessEqual(self.successes(enrollment, step), 1)


# ── Part F: pause during execution ───────────────────────────────────────────

class PauseDuringExecutionTests(ExecutionBase):
    def setUp(self):
        super().setUp()
        self.dm = self._step('direct_message', order=1)

    def test_a_task_queued_before_the_pause_performs_nothing(self):
        enrollment = self._enroll(self.dm)
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(is_processing=True)
        provider = FakeProvider(CONNECTED_PROFILE)
        pause_sequence(self.sequence)

        with patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as send_cls:
            send_cls.return_value = provider
            result = send_linkedin_sequence_step_task.apply(args=[str(enrollment.id)]).get()

        self.assertEqual(result, {'skipped': True, 'reason': 'not_active'})
        self.assertEqual(provider.outbound_count, 0)
        enrollment.refresh_from_db()
        self.assertFalse(enrollment.is_processing)
        self.assertEqual(enrollment.current_step_id, self.dm.id)
        self.assertEqual(self.successes(enrollment, self.dm), 0)

    def test_resume_reschedules_without_duplicating_attempts(self):
        enrollments = [self._enroll(self.dm) for _ in range(6)]
        scheduled = LinkedInStepExecution.objects.create(
            workspace=self.workspace, sequence=self.sequence, enrollment=enrollments[0],
            step=self.dm, sender_connection=self.account_a,
            status=LinkedInStepExecutionStatus.SCHEDULED, attempt_number=1,
        )
        pause_sequence(self.sequence)

        resume_sequence(self.sequence)

        self.assertEqual(
            LinkedInStepExecution.objects.filter(enrollment=enrollments[0], step=self.dm).count(), 1,
        )
        scheduled.refresh_from_db()
        self.assertEqual(scheduled.status, LinkedInStepExecutionStatus.SCHEDULED)
        slots = set()
        for enr in enrollments:
            enr.refresh_from_db()
            self.assertEqual(enr.current_step_id, self.dm.id)
            slots.add(enr.next_send_at)
        self.assertEqual(len(slots), 6, 'resume must not stack leads on one timestamp')

    def test_pausing_after_a_send_does_not_undo_it(self):
        enrollment = self._enroll(self.dm)
        provider = FakeProvider(CONNECTED_PROFILE)
        self.run_step(enrollment, provider)

        pause_sequence(self.sequence)
        resume_sequence(self.sequence)

        self.assertEqual(len(provider.chats), 1)
        self.assertEqual(self.successes(enrollment, self.dm), 1)


# ── Parts G, H: the account changes underneath the lead ──────────────────────

class AccountChangeDuringExecutionTests(ExecutionBase):
    def setUp(self):
        super().setUp()
        self.account_c = self._connection('acc_c', 'sender_c')
        self.sequence.sender_pool = [
            {'connection_id': str(c.id), 'weight': 50}
            for c in (self.account_a, self.account_b, self.account_c)
        ]
        self.sequence.save(update_fields=['sender_pool'])
        self.invite = self._step('connection_request', order=1)
        self.dm = self._step('direct_message', order=2)
        self.invite.next_step_yes = self.dm
        self.invite.save(update_fields=['next_step_yes'])

    def _drop_c(self):
        self.sequence.sender_pool = [
            e for e in self.sequence.sender_pool
            if e['connection_id'] != str(self.account_c.id)
        ]
        self.sequence.save(update_fields=['sender_pool'])

    def test_c_invites_then_is_removed_and_a_never_re_invites(self):
        enrollment = self._enroll(self.invite, connection=self.account_c)
        provider = FakeProvider(STRANGER_PROFILE)
        self.run_step(enrollment, provider)
        self.assertEqual(len(provider.invitations), 1)
        self.assertEqual(provider.invitations[0][0], 'acc_c')

        self._drop_c()
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])
        enrollment.refresh_from_db()
        self.assertNotEqual(enrollment.sender_connection_id, self.account_c.id)
        self.assertEqual(relationship_connection(enrollment).id, self.account_c.id)

        # The new owner runs the next dispatch: still nobody's connection.
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(
            next_send_at=timezone.now() - dt.timedelta(minutes=1)
        )
        self.run_step(enrollment, provider)

        self.assertEqual(len(provider.invitations), 1, 'the new owner must not re-invite')
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, self.invite.id)
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.CONNECTION_SENT)

    def test_acceptance_of_cs_invitation_is_seen_after_the_hand_over(self):
        enrollment = self._enroll(self.invite, connection=self.account_c)
        provider = FakeProvider(STRANGER_PROFILE)
        self.run_step(enrollment, provider)
        self._drop_c()
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        # Only C sees the lead as connected — it is C's invitation they accepted.
        provider = FakeProvider(
            STRANGER_PROFILE, profile_by_account={'acc_c': CONNECTED_PROFILE},
        )
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(
            next_send_at=timezone.now() - dt.timedelta(minutes=1)
        )
        self.run_step(enrollment, provider)

        self.assertIn('acc_c', provider.profiles_asked)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.CONNECTED)
        self.assertEqual(enrollment.current_step_id, self.dm.id)
        self.assertEqual(len(provider.invitations), 0)

    def test_reassignment_mid_flight_does_not_duplicate_or_reset(self):
        enrollment = self._enroll(self.dm, connection=self.account_c)
        provider = FakeProvider(CONNECTED_PROFILE)
        self.run_step(enrollment, provider)
        enrollment.refresh_from_db()
        step_after_send = enrollment.current_step_id

        self._drop_c()
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        enrollment.refresh_from_db()
        self.assertEqual(len(provider.chats), 1)
        self.assertEqual(enrollment.current_step_id, step_after_send)
        self.assertEqual(self.successes(enrollment, self.dm), 1)
        execution = LinkedInStepExecution.objects.get(
            enrollment=enrollment, step=self.dm, status=LinkedInStepExecutionStatus.SUCCESS,
        )
        self.assertEqual(execution.sender_connection_id, self.account_c.id)

    def test_a_disconnected_account_hands_the_lead_over_at_send_time(self):
        enrollment = self._enroll(self.dm, connection=self.account_c)
        self.account_c.status = LinkedInConnectionStatus.DISCONNECTED
        self.account_c.save(update_fields=['status'])
        self._drop_c()
        provider = FakeProvider(CONNECTED_PROFILE)

        result = self.send_directly(enrollment, provider)

        self.assertEqual(result['status'], 'sent', result)
        enrollment.refresh_from_db()
        self.assertIn(enrollment.sender_connection_id, {self.account_a.id, self.account_b.id})
        self.assertEqual(len(provider.chats), 1)
        self.assertNotEqual(provider.chats[0][0], 'acc_c')

    def test_the_last_account_going_away_blocks_recoverably(self):
        enrollment = self._enroll(self.dm, connection=self.account_c)
        for account in (self.account_a, self.account_b, self.account_c):
            account.status = LinkedInConnectionStatus.DISCONNECTED
            account.save(update_fields=['status'])
        provider = FakeProvider(CONNECTED_PROFILE)

        result = self.send_directly(enrollment, provider)

        self.assertEqual(result['status'], 'paused')
        self.assertEqual(provider.outbound_count, 0)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.PAUSED)
        self.assertIn(NO_AVAILABLE_SENDER, enrollment.error_message)
        self.assertEqual(enrollment.current_step_id, self.dm.id, 'the lead is parked, not lost')


# ── Part I: reply and stop-on-reply ──────────────────────────────────────────

class ReplyStopTests(ExecutionBase):
    def setUp(self):
        super().setUp()
        self.dm1 = self._step('direct_message', order=1, message_text='First')
        self.dm2 = self._step('direct_message', order=2, message_text='Follow up')
        self.dm1.next_step_yes = self.dm2
        self.dm1.save(update_fields=['next_step_yes'])

    def test_a_reply_stops_a_task_that_was_already_scheduled(self):
        enrollment = self._enroll(self.dm1)
        provider = FakeProvider(CONNECTED_PROFILE)
        self.run_step(enrollment, provider)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, self.dm2.id)

        # The lead answers before the queued follow-up runs.
        log = LinkedInSendLog.objects.get(sequence_enrollment=enrollment, sequence_step=self.dm1)
        log.replied_at = timezone.now()
        log.save(update_fields=['replied_at'])
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(
            next_send_at=timezone.now() - dt.timedelta(minutes=1)
        )

        result = self.run_step(enrollment, provider)

        self.assertEqual(result['reason'], 'lead_replied')
        self.assertEqual(len(provider.chats), 1, 'the follow-up must not go out')
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.REPLIED)
        self.assertIsNone(enrollment.next_send_at)

    def test_a_replied_lead_is_left_alone_by_pause_resume_and_reassignment(self):
        enrollment = self._enroll(self.dm2, status=LinkedInEnrollmentStatus.REPLIED)
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(next_send_at=None)

        pause_sequence(self.sequence)
        resume_sequence(self.sequence)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_a.id])

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.REPLIED)
        self.assertIsNone(enrollment.next_send_at)

    def test_one_lead_replying_does_not_stop_another(self):
        replier = self._enroll(self.dm1)
        other = self._enroll(self.dm1)
        provider = FakeProvider(CONNECTED_PROFILE)
        self.run_step(replier, provider)
        log = LinkedInSendLog.objects.get(sequence_enrollment=replier, sequence_step=self.dm1)
        log.replied_at = timezone.now()
        log.save(update_fields=['replied_at'])

        self.run_step(other, provider)

        other.refresh_from_db()
        self.assertEqual(len(provider.chats), 2)
        self.assertNotEqual(other.status, LinkedInEnrollmentStatus.REPLIED)


# ── Parts L, M, N, P: windows, limits, sharing, stale clocks ─────────────────

class LimitsAndSchedulingTests(ExecutionBase):
    def setUp(self):
        super().setUp()
        self.invite = self._step('connection_request', order=1)
        self.dm = self._step('direct_message', order=2)

    def test_an_account_at_its_action_limit_defers_instead_of_sending(self):
        self.account_a.connection_request_daily_limit = 1
        self.account_a.connection_request_daily_send_count = 1
        self.account_a.daily_send_reset_at = timezone.localdate()
        self.account_a.save()
        self.sequence.sender_pool = [{'connection_id': str(self.account_a.id), 'weight': 50}]
        self.sequence.save(update_fields=['sender_pool'])
        enrollment = self._enroll(self.invite)
        provider = FakeProvider(STRANGER_PROFILE)

        result = self.send_directly(enrollment, provider)

        self.assertEqual(result['reason'], 'account_daily_limit_reached')
        self.assertEqual(len(provider.invitations), 0)
        enrollment.refresh_from_db()
        self.assertGreater(enrollment.next_send_at, timezone.now())
        self.assertEqual(enrollment.current_step_id, self.invite.id)

    def test_the_message_limit_is_separate_from_the_invite_limit(self):
        self.account_a.message_daily_limit = 1
        self.account_a.message_daily_send_count = 1
        self.account_a.daily_send_reset_at = timezone.localdate()
        self.account_a.save()
        self.sequence.sender_pool = [{'connection_id': str(self.account_a.id), 'weight': 50}]
        self.sequence.save(update_fields=['sender_pool'])
        provider = FakeProvider(STRANGER_PROFILE)

        dm_result = self.send_directly(self._enroll(self.dm), provider)
        invite_result = self.send_directly(self._enroll(self.invite), provider)

        self.assertEqual(dm_result['reason'], 'account_daily_limit_reached')
        self.assertEqual(invite_result['status'], 'sent', 'invites have their own allowance')
        self.assertEqual(len(provider.invitations), 1)

    def test_the_note_sublimit_sends_the_invite_without_a_note(self):
        self.account_a.connection_request_note_daily_limit = 1
        self.account_a.connection_request_note_daily_send_count = 1
        self.account_a.daily_send_reset_at = timezone.localdate()
        self.account_a.save()
        enrollment = self._enroll(self.invite)
        provider = FakeProvider(STRANGER_PROFILE)

        result = self.send_directly(enrollment, provider)

        self.assertEqual(result['status'], 'sent')
        self.assertEqual(len(provider.invitations), 1)
        self.assertIsNone(provider.invitations[0][2], 'note allowance is used up')

    def test_a_send_outside_the_window_is_deferred_into_the_window(self):
        self.sequence.send_window_start = dt.time(9, 0)
        self.sequence.send_window_end = dt.time(9, 1)
        self.sequence.save(update_fields=['send_window_start', 'send_window_end'])
        enrollment = self._enroll(self.dm)
        provider = FakeProvider(CONNECTED_PROFILE)

        result = self.send_directly(enrollment, provider)

        if result.get('reason') == 'outside_sending_window':
            self.assertEqual(provider.outbound_count, 0)
            enrollment.refresh_from_db()
            local = enrollment.next_send_at.astimezone(dt.timezone.utc)
            self.assertEqual((local.hour, local.minute), (9, 0))
        else:  # the suite happens to run inside that one-minute window
            self.assertEqual(result['status'], 'sent')

    def test_two_campaigns_on_one_account_do_not_book_the_same_capacity(self):
        shared = self._connection('acc_shared', 'shared', connection_request_daily_limit=10)
        other = self._sequence('Other Campaign', connection=shared)
        other_step = self._step('connection_request', order=1, sequence=other, node_id='o1')
        for _ in range(8):
            self._enroll(other_step, connection=shared, sequence=other, due=False)

        self.sequence.sender_pool = [{'connection_id': str(shared.id), 'weight': 50}]
        self.sequence.save(update_fields=['sender_pool'])
        mine = [self._enroll(self.invite, connection=shared) for _ in range(6)]
        from apps.linkedin_campaigns.services.progressive_scheduler import (
            reschedule_sequence_enrollments_progressively,
        )
        reschedule_sequence_enrollments_progressively(self.sequence)

        by_day = {}
        for enr in mine:
            enr.refresh_from_db()
            day = enr.next_send_at.astimezone(dt.timezone.utc).date()
            by_day[day] = by_day.get(day, 0) + 1
        first_day = min(by_day)
        self.assertLessEqual(
            by_day[first_day], 2,
            'the other campaign already holds 8 of the 10 invites for that day',
        )

    def test_a_stale_due_time_produces_one_action_not_a_burst(self):
        enrollment = self._enroll(self.dm)
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(
            next_send_at=timezone.now() - dt.timedelta(days=3)
        )
        provider = FakeProvider(CONNECTED_PROFILE)

        for _ in range(3):
            self.run_step(enrollment, provider)

        self.assertEqual(len(provider.chats), 1)
        enrollment.refresh_from_db()
        self.assertEqual(self.successes(enrollment, self.dm), 1)

    def test_the_dispatcher_takes_overdue_work_in_schedule_order(self):
        from apps.linkedin_campaigns.tasks import process_due_linkedin_sequence_enrollments

        oldest = self._enroll(self.dm)
        newest = self._enroll(self.dm)
        LinkedInSequenceEnrollment.objects.filter(pk=oldest.pk).update(
            next_send_at=timezone.now() - dt.timedelta(days=2))
        LinkedInSequenceEnrollment.objects.filter(pk=newest.pk).update(
            next_send_at=timezone.now() - dt.timedelta(minutes=1))

        with patch('apps.linkedin_campaigns.tasks.send_linkedin_sequence_step_task') as task:
            process_due_linkedin_sequence_enrollments()

        dispatched = [call.args[0] for call in task.delay.call_args_list]
        self.assertEqual(dispatched, [str(oldest.id), str(newest.id)])


# ── Parts R, S: the ledger tells the truth afterwards ────────────────────────

class LedgerIntegrityTests(ExecutionBase):
    def setUp(self):
        super().setUp()
        self.account_c = self._connection('acc_c', 'sender_c')
        self.sequence.sender_pool = [
            {'connection_id': str(c.id), 'weight': 50}
            for c in (self.account_a, self.account_c)
        ]
        self.sequence.save(update_fields=['sender_pool'])
        self.invite = self._step('connection_request', order=1)
        self.dm = self._step('direct_message', order=2)

    def test_analytics_credit_the_account_that_actually_sent(self):
        from apps.linkedin_campaigns.services.account_analytics import (
            get_campaign_account_stats,
            get_campaign_tasks,
        )

        invited = []
        for _ in range(3):
            enrollment = self._enroll(self.invite, connection=self.account_c)
            self.run_step(enrollment, FakeProvider(STRANGER_PROFILE))
            invited.append(enrollment)

        # C leaves; A picks up new work.
        self.sequence.sender_pool = [{'connection_id': str(self.account_a.id), 'weight': 50}]
        self.sequence.save(update_fields=['sender_pool'])
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])
        for _ in range(2):
            enrollment = self._enroll(self.dm, connection=self.account_a)
            self.run_step(enrollment, FakeProvider(CONNECTED_PROFILE))

        stats = get_campaign_account_stats(self.sequence)
        rows = {row['connection_id']: row for row in stats['accounts']}
        self.assertEqual(rows[str(self.account_c.id)]['tasks']['connection_request']['sent'], 3)
        self.assertEqual(rows[str(self.account_a.id)]['tasks']['direct_message']['sent'], 2)
        self.assertEqual(rows[str(self.account_c.id)]['tasks']['direct_message']['sent'], 0)

        tasks = get_campaign_tasks(self.sequence, page=1, page_size=50)
        self.assertGreaterEqual(len(tasks['results']), 5)

    def test_every_relationship_survives_a_graph_save_after_a_hand_over(self):
        from apps.linkedin_campaigns.services.sequence_engine import (
            compile_react_flow_to_sequence_steps,
        )

        enrollment = self._enroll(self.invite, connection=self.account_c)
        self.run_step(enrollment, FakeProvider(STRANGER_PROFILE))
        self.sequence.sender_pool = [{'connection_id': str(self.account_a.id), 'weight': 50}]
        self.sequence.save(update_fields=['sender_pool'])
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        self.sequence.dag_graph = {
            'nodes': [
                {'id': 'n1', 'type': 'action', 'data': {'action_type': 'connection_request'}},
                {'id': 'n2', 'type': 'action', 'data': {'action_type': 'direct_message'}},
            ],
            'edges': [{'id': 'e1', 'source': 'n1', 'target': 'n2'}],
        }
        self.sequence.save(update_fields=['dag_graph'])
        compile_react_flow_to_sequence_steps(self.sequence)
        pause_sequence(self.sequence)
        resume_sequence(self.sequence)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, self.invite.id)
        execution = LinkedInStepExecution.objects.get(
            enrollment=enrollment, step=self.invite, status=LinkedInStepExecutionStatus.SUCCESS,
        )
        self.assertEqual(execution.sender_connection_id, self.account_c.id)
        log = LinkedInSendLog.objects.get(sequence_enrollment=enrollment, sequence_step=self.invite)
        self.assertEqual(log.sender_connection_id, self.account_c.id)
        self.assertEqual(log.status, LinkedInSendLogStatus.SENT)
        history = LinkedInMessageHistory.objects.filter(enrollment=enrollment)
        for row in history:
            self.assertIsNotNone(row.step_id)
        self.assertEqual(relationship_connection(enrollment).id, self.account_c.id)

    def test_no_orphaned_progress_after_the_whole_lifecycle(self):
        enrollment = self._enroll(self.invite, connection=self.account_c)
        self.run_step(enrollment, FakeProvider(STRANGER_PROFILE))
        self.sequence.sender_pool = [{'connection_id': str(self.account_a.id), 'weight': 50}]
        self.sequence.save(update_fields=['sender_pool'])
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])
        pause_sequence(self.sequence)
        resume_sequence(self.sequence)

        enrollment.refresh_from_db()
        self.assertIsNotNone(enrollment.current_step_id)
        self.assertIsNotNone(enrollment.sender_connection_id)
        for execution in LinkedInStepExecution.objects.filter(enrollment=enrollment):
            self.assertIsNotNone(execution.step_id)
            self.assertIsNotNone(execution.sender_connection_id)
        for log in LinkedInSendLog.objects.filter(sequence_enrollment=enrollment):
            self.assertIsNotNone(log.sequence_step_id)
            self.assertIsNotNone(log.sender_connection_id)
