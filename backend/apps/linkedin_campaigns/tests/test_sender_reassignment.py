"""Taking a LinkedIn account off a campaign.

An account leaves a campaign in several ways — removed from the sender pool,
disconnected, expired — and all of them have to end the same way: the leads it was
carrying move to the accounts that remain, at exactly the step they had reached,
and nothing they have already been sent is sent again.

The subtle half is the relationship. A connection request is sent *by* an account,
and LinkedIn only ever tells that account the invitation was accepted. So the lead
keeps a second, historical owner: whoever invited them. The new owner performs the
future work; the original inviter is still the account the acceptance is read from.
"""

import datetime as dt
from unittest.mock import MagicMock, patch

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
from apps.linkedin_campaigns.services.sender_reassignment import (
    NO_AVAILABLE_SENDER,
    is_recoverably_blocked,
    reassign_enrollments_from_sender_account,
    relationship_connection,
)
from apps.workspaces.models import Workspace, WorkspaceMembership


class ReassignmentBase(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Reassign WS')
        self.account_a = self._connection('acc_a', 'sender_a', is_default=True)
        self.account_b = self._connection('acc_b', 'sender_b')
        self.account_c = self._connection('acc_c', 'sender_c')
        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.account_a,
            name='Reassign Campaign',
            status=LinkedInSequenceStatus.ACTIVE,
            trigger_type=LinkedInSequenceTriggerType.MANUAL_ENROLLMENT,
            # Always open, so these tests assert on reassignment rather than on
            # what time of day they happen to run at.
            send_window_start=dt.time(0, 0),
            send_window_end=dt.time(23, 59),
            send_weekdays=[0, 1, 2, 3, 4, 5, 6],
            timezone='UTC',
            sender_pool=self._pool(self.account_a, self.account_b, self.account_c),
        )
        self.invite_step = LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            node_id='n1',
            step_order=1,
            action_type='connection_request',
            message_text='Hi {first_name}',
        )
        self.message_step = LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            node_id='n2',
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
            connection_request_daily_limit=limits.get('connection_request_daily_limit', 30),
            message_daily_limit=limits.get('message_daily_limit', 30),
            inmail_daily_limit=limits.get('inmail_daily_limit', 30),
        )

    def _pool(self, *connections):
        return [{'connection_id': str(c.id), 'weight': 50} for c in connections]

    def _lead(self):
        self._lead_seq += 1
        email = f'reassign_lead_{self._lead_seq}@x.com'
        return Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email=email, full_name=f'Reassign {self._lead_seq}'),
            email=email,
            first_name=f'Lead{self._lead_seq}',
            linkedin_url=f'https://linkedin.com/in/reassign-lead-{self._lead_seq}',
            consent_given=True,
        )

    def _enroll(self, connection, *, step=None, status=LinkedInEnrollmentStatus.ACTIVE, lead=None):
        step = step or self.invite_step
        return LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=lead or self._lead(),
            sender_connection=connection,
            status=status,
            current_step=step,
            current_step_order=step.step_order,
            next_send_at=timezone.now() + dt.timedelta(hours=1),
        )

    def _record_invite(self, enrollment, connection):
        """The ledger a completed connection request leaves behind."""
        execution = LinkedInStepExecution.objects.create(
            workspace=self.workspace,
            sequence=self.sequence,
            enrollment=enrollment,
            step=self.invite_step,
            sender_connection=connection,
            status=LinkedInStepExecutionStatus.SUCCESS,
            attempt_number=1,
            completed_at=timezone.now(),
        )
        log = LinkedInSendLog.objects.create(
            workspace=self.workspace,
            lead=enrollment.lead,
            recipient_linkedin_url=enrollment.lead.linkedin_url,
            sequence_enrollment=enrollment,
            sequence_step=self.invite_step,
            sender_connection=connection,
            status=LinkedInSendLogStatus.SENT,
            sent_at=timezone.now(),
        )
        return execution, log

    def _drop_from_pool(self, *connections):
        dropped = {str(c.id) for c in connections}
        self.sequence.sender_pool = [
            entry for entry in self.sequence.sender_pool
            if entry['connection_id'] not in dropped
        ]
        self.sequence.save(update_fields=['sender_pool'])

    def _assigned_counts(self):
        counts = {}
        for enr in LinkedInSequenceEnrollment.objects.filter(sequence=self.sequence):
            counts[enr.sender_connection_id] = counts.get(enr.sender_connection_id, 0) + 1
        return counts


class BasicRedistributionTests(ReassignmentBase):
    def test_pending_leads_move_off_the_removed_account(self):
        for _ in range(34):
            self._enroll(self.account_a)
        for _ in range(33):
            self._enroll(self.account_b)
        moved = [self._enroll(self.account_c) for _ in range(33)]

        self._drop_from_pool(self.account_c)
        result = reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        self.assertEqual(result['reassigned'], 33)
        counts = self._assigned_counts()
        self.assertNotIn(self.account_c.id, counts)
        self.assertEqual(counts[self.account_a.id] + counts[self.account_b.id], 100)
        for enr in moved:
            enr.refresh_from_db()
            self.assertIn(enr.sender_connection_id, {self.account_a.id, self.account_b.id})

    def test_redistribution_follows_capacity_not_a_flat_split(self):
        small = self._connection('acc_small', 'small', connection_request_daily_limit=10)
        large = self._connection('acc_large', 'large', connection_request_daily_limit=20)
        self.sequence.sender_pool = self._pool(small, large, self.account_c)
        self.sequence.save(update_fields=['sender_pool'])
        for _ in range(30):
            self._enroll(self.account_c)

        self._drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        counts = self._assigned_counts()
        # 10/day and 20/day, so a third and two thirds — not 15/15.
        self.assertEqual(counts[small.id], 10)
        self.assertEqual(counts[large.id], 20)

    def test_multiple_accounts_can_be_removed_at_once(self):
        account_d = self._connection('acc_d', 'sender_d')
        self.sequence.sender_pool = self._pool(
            self.account_a, self.account_b, self.account_c, account_d
        )
        self.sequence.save(update_fields=['sender_pool'])
        for _ in range(6):
            self._enroll(self.account_c)
        for _ in range(6):
            self._enroll(account_d)

        self._drop_from_pool(self.account_c, account_d)
        result = reassign_enrollments_from_sender_account(
            self.sequence, [self.account_c.id, account_d.id]
        )

        self.assertEqual(result['reassigned'], 12)
        counts = self._assigned_counts()
        self.assertEqual(set(counts), {self.account_a.id, self.account_b.id})
        self.assertEqual(counts[self.account_a.id], 6)
        self.assertEqual(counts[self.account_b.id], 6)

    def test_terminal_enrollments_are_never_reassigned(self):
        terminal = {}
        for status in (
            LinkedInEnrollmentStatus.COMPLETED,
            LinkedInEnrollmentStatus.REPLIED,
            LinkedInEnrollmentStatus.REMOVED,
            LinkedInEnrollmentStatus.UNSUBSCRIBED,
            LinkedInEnrollmentStatus.STOPPED,
        ):
            terminal[status] = self._enroll(self.account_c, status=status)
        pending = self._enroll(self.account_c)

        self._drop_from_pool(self.account_c)
        result = reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        self.assertEqual(result['reassigned'], 1)
        for status, enr in terminal.items():
            enr.refresh_from_db()
            self.assertEqual(enr.sender_connection_id, self.account_c.id, status)
            self.assertEqual(enr.status, status)
        pending.refresh_from_db()
        self.assertNotEqual(pending.sender_connection_id, self.account_c.id)

    def test_reassignment_never_touches_sequence_progress(self):
        enrollment = self._enroll(
            self.account_c, step=self.message_step, status=LinkedInEnrollmentStatus.CONNECTED
        )
        before = (
            enrollment.current_step_id,
            enrollment.current_step_order,
            enrollment.status,
            enrollment.last_sent_at,
            enrollment.completed_at,
        )

        self._drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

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
        self.assertEqual(LinkedInSequenceEnrollment.objects.filter(sequence=self.sequence).count(), 1)

    def test_reassigned_leads_are_scheduled_progressively(self):
        moved = [self._enroll(self.account_c) for _ in range(12)]

        self._drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        slots = {}
        now = timezone.now()
        for enr in moved:
            enr.refresh_from_db()
            self.assertIsNotNone(enr.next_send_at)
            key = (enr.sender_connection_id, enr.next_send_at)
            slots[key] = slots.get(key, 0) + 1
        self.assertEqual(
            {k: n for k, n in slots.items() if n > 1}, {},
            'reassigned leads must not be stacked on one timestamp',
        )
        self.assertTrue(all(k[1] >= now - dt.timedelta(minutes=1) for k in slots))


class LedgerAndRelationshipTests(ReassignmentBase):
    def test_original_inviting_account_is_recoverable_after_reassignment(self):
        enrollment = self._enroll(self.account_c, status=LinkedInEnrollmentStatus.CONNECTION_SENT)
        self._record_invite(enrollment, self.account_c)

        self._drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        enrollment.refresh_from_db()
        self.assertNotEqual(enrollment.sender_connection_id, self.account_c.id)
        self.assertEqual(relationship_connection(enrollment).id, self.account_c.id)

    def test_historical_rows_keep_their_original_sender(self):
        enrollment = self._enroll(self.account_c, status=LinkedInEnrollmentStatus.CONNECTION_SENT)
        execution, log = self._record_invite(enrollment, self.account_c)
        history = LinkedInMessageHistory.objects.create(
            workspace=self.workspace,
            lead=enrollment.lead,
            sequence=self.sequence,
            enrollment=enrollment,
            step=self.invite_step,
            sender_connection=self.account_c,
            direction=LinkedInMessageDirection.OUTBOUND,
            action_type='connection_request',
            message_text='Hi',
        )

        self._drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        execution.refresh_from_db()
        log.refresh_from_db()
        history.refresh_from_db()
        self.assertEqual(execution.sender_connection_id, self.account_c.id)
        self.assertEqual(execution.status, LinkedInStepExecutionStatus.SUCCESS)
        self.assertEqual(log.sender_connection_id, self.account_c.id)
        self.assertEqual(log.status, LinkedInSendLogStatus.SENT)
        self.assertEqual(history.sender_connection_id, self.account_c.id)

    def test_open_execution_moves_in_place_without_a_new_attempt(self):
        enrollment = self._enroll(self.account_c)
        scheduled = LinkedInStepExecution.objects.create(
            workspace=self.workspace,
            sequence=self.sequence,
            enrollment=enrollment,
            step=self.invite_step,
            sender_connection=self.account_c,
            status=LinkedInStepExecutionStatus.SCHEDULED,
            attempt_number=1,
            scheduled_at=enrollment.next_send_at,
        )

        self._drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        enrollment.refresh_from_db()
        scheduled.refresh_from_db()
        self.assertEqual(scheduled.sender_connection_id, enrollment.sender_connection_id)
        self.assertEqual(scheduled.scheduled_at, enrollment.next_send_at)
        self.assertEqual(scheduled.attempt_number, 1)
        self.assertEqual(
            LinkedInStepExecution.objects.filter(enrollment=enrollment).count(), 1,
            'changing the sender must not mint another attempt',
        )


class NoAvailableSenderTests(ReassignmentBase):
    def test_last_account_removed_blocks_recoverably(self):
        enrollment = self._enroll(self.account_c)
        self.sequence.sender_pool = []
        self.sequence.sender_connection = None
        self.sequence.save(update_fields=['sender_pool', 'sender_connection'])

        result = reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        self.assertEqual(result['blocked'], 1)
        self.assertEqual(result['reassigned'], 0)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.PAUSED)
        self.assertIn(NO_AVAILABLE_SENDER, enrollment.error_message)
        self.assertIsNone(enrollment.next_send_at)
        # The lead is parked, not finished, and has not moved in the tree.
        self.assertEqual(enrollment.current_step_id, self.invite_step.id)
        self.assertTrue(is_recoverably_blocked(enrollment))

    def test_blocked_lead_is_released_when_an_account_returns(self):
        enrollment = self._enroll(self.account_c)
        self.sequence.sender_pool = []
        self.sequence.sender_connection = None
        self.sequence.save(update_fields=['sender_pool', 'sender_connection'])
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        # A working account is added back.
        self.sequence.sender_pool = self._pool(self.account_a)
        self.sequence.sender_connection = self.account_a
        self.sequence.save(update_fields=['sender_pool', 'sender_connection'])
        result = reassign_enrollments_from_sender_account(self.sequence)

        self.assertEqual(result['reassigned'], 1)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.sender_connection_id, self.account_a.id)
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.ACTIVE)
        self.assertEqual(enrollment.error_message, '')
        self.assertIsNotNone(enrollment.next_send_at)
        self.assertEqual(enrollment.current_step_id, self.invite_step.id)

    def test_a_hand_paused_lead_is_not_revived(self):
        paused = self._enroll(self.account_c, status=LinkedInEnrollmentStatus.PAUSED)
        self._drop_from_pool(self.account_c)

        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        paused.refresh_from_db()
        self.assertEqual(paused.status, LinkedInEnrollmentStatus.PAUSED)
        self.assertEqual(paused.sender_connection_id, self.account_c.id)


class IdempotencyAndConcurrencyTests(ReassignmentBase):
    def test_running_reassignment_twice_changes_nothing_the_second_time(self):
        enrollment = self._enroll(self.account_c, status=LinkedInEnrollmentStatus.CONNECTION_SENT)
        execution, log = self._record_invite(enrollment, self.account_c)
        self._drop_from_pool(self.account_c)

        first = reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])
        enrollment.refresh_from_db()
        owner_after_first = enrollment.sender_connection_id
        step_after_first = enrollment.current_step_id

        second = reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        self.assertEqual(first['reassigned'], 1)
        self.assertEqual(second['reassigned'], 0)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.sender_connection_id, owner_after_first)
        self.assertEqual(enrollment.current_step_id, step_after_first)
        self.assertEqual(LinkedInSequenceEnrollment.objects.filter(sequence=self.sequence).count(), 1)
        self.assertEqual(LinkedInStepExecution.objects.filter(enrollment=enrollment).count(), 1)
        execution.refresh_from_db()
        log.refresh_from_db()
        self.assertEqual(execution.sender_connection_id, self.account_c.id)
        self.assertEqual(log.sender_connection_id, self.account_c.id)

    def test_an_enrollment_a_worker_is_processing_is_left_alone(self):
        in_flight = self._enroll(self.account_c)
        idle = self._enroll(self.account_c)
        LinkedInSequenceEnrollment.objects.filter(pk=in_flight.pk).update(is_processing=True)
        self._drop_from_pool(self.account_c)

        result = reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        self.assertEqual(result['reassigned'], 1)
        self.assertEqual(result['skipped_in_flight'], 1)
        in_flight.refresh_from_db()
        idle.refresh_from_db()
        self.assertEqual(in_flight.sender_connection_id, self.account_c.id)
        self.assertNotEqual(idle.sender_connection_id, self.account_c.id)

    def test_a_skipped_in_flight_lead_is_handed_over_by_the_send_path(self):
        """The worker itself moves the lead once it finds its account unusable."""
        from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step

        enrollment = self._enroll(self.account_c, step=self.message_step)
        self.account_c.status = LinkedInConnectionStatus.DISCONNECTED
        self.account_c.save(update_fields=['status'])
        self._drop_from_pool(self.account_c)

        with patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as unipile:
            client = MagicMock()
            client.get_profile.return_value = {
                'provider_id': 'prov_1', 'network_distance': 'FIRST_DEGREE',
            }
            client.start_chat.return_value = {'chat_id': 'chat_1', 'message_id': 'msg_1'}
            unipile.return_value = client
            result = send_linkedin_sequence_step(enrollment)

        self.assertEqual(result['status'], 'sent', result)
        enrollment.refresh_from_db()
        self.assertIn(enrollment.sender_connection_id, {self.account_a.id, self.account_b.id})
        self.assertNotEqual(enrollment.sender_connection_id, self.account_c.id)


class ConnectionRequestAfterReassignmentTests(ReassignmentBase):
    """The rule that matters most: a handed-over lead is never invited twice."""

    def _send(self, enrollment, profile):
        from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step

        with patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as unipile:
            client = MagicMock()
            client.get_profile.return_value = profile
            client.send_invitation.return_value = {'invitation_id': 'inv_new'}
            client.start_chat.return_value = {'chat_id': 'chat_1', 'message_id': 'msg_1'}
            unipile.return_value = client
            result = send_linkedin_sequence_step(enrollment)
        return result, client

    def _run_step(self, enrollment, profile_for):
        """Drive the enrollment the way the beat dispatcher does."""
        from apps.linkedin_campaigns.services.sequence_engine import evaluate_next_sequence_step

        client = MagicMock()
        client.get_profile.side_effect = profile_for
        client.send_invitation.return_value = {'invitation_id': 'inv_new'}
        client.start_chat.return_value = {'chat_id': 'chat_1', 'message_id': 'msg_1'}
        with patch('apps.linkedin_campaigns.services.sequence_engine.Unipile') as engine_unipile, \
                patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as send_unipile:
            engine_unipile.return_value = client
            send_unipile.return_value = client
            result = evaluate_next_sequence_step(enrollment)
        return result, client

    def test_new_owner_does_not_re_invite_a_lead_c_already_invited(self):
        enrollment = self._enroll(self.account_c, status=LinkedInEnrollmentStatus.CONNECTION_SENT)
        execution, log = self._record_invite(enrollment, self.account_c)
        self._drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])
        # Reassignment keeps a future-scheduled action in the future, so bring the
        # acceptance re-check forward to run it here.
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(
            next_send_at=timezone.now() - dt.timedelta(minutes=1))
        enrollment.refresh_from_db()

        # Still nobody's connection: the invitation C sent has not been accepted.
        result, client = self._run_step(
            enrollment, lambda _account, _slug: {'provider_id': 'p1', 'network_distance': 2},
        )

        client.send_invitation.assert_not_called()
        # No pending branch is wired, so the lead keeps waiting on C's invitation
        # instead of being invited again by its new owner.
        self.assertEqual(result['status'], 'deferred')
        self.assertEqual(result['reason'], 'waiting_for_acceptance')
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, self.invite_step.id)
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.CONNECTION_SENT)
        execution.refresh_from_db()
        log.refresh_from_db()
        self.assertEqual(execution.sender_connection_id, self.account_c.id)
        self.assertEqual(log.sender_connection_id, self.account_c.id)

    def test_an_already_sent_invite_never_stalls_the_lead(self):
        """Reaching the send path with the invite already logged must not loop.

        The duplicate-send guard used to return `already_sent` and leave
        `next_send_at` where it was, so the dispatcher picked the lead up again on
        every beat, forever.
        """
        from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step

        enrollment = self._enroll(self.account_c)
        self._record_invite(enrollment, self.account_c)
        self._drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])
        enrollment.refresh_from_db()
        before = enrollment.next_send_at

        result, client = self._send(enrollment, {'provider_id': 'p1', 'network_distance': 2})

        client.send_invitation.assert_not_called()
        self.assertEqual(result['reason'], 'already_sent')
        enrollment.refresh_from_db()
        self.assertGreater(enrollment.next_send_at, before)
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.CONNECTION_SENT)
        self.assertEqual(enrollment.current_step_id, self.invite_step.id)

    def test_acceptance_is_read_from_the_original_inviter(self):
        """C's invite was accepted; the new owner must see that, not re-invite."""
        enrollment = self._enroll(self.account_c, status=LinkedInEnrollmentStatus.CONNECTION_SENT)
        self._record_invite(enrollment, self.account_c)
        self._drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(
            next_send_at=timezone.now() - dt.timedelta(minutes=1))
        enrollment.refresh_from_db()
        new_owner = enrollment.sender_connection

        def profile_for(account_id, _slug):
            # Only C sees the lead as a 1st-degree connection.
            connected = account_id == self.account_c.unipile_account_id
            return {
                'provider_id': 'p1',
                'network_distance': 'FIRST_DEGREE' if connected else 2,
            }

        result, client = self._run_step(enrollment, profile_for)

        client.send_invitation.assert_not_called()
        self.assertEqual(result['status'], 'accepted')
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.CONNECTED)
        # Took the accepted branch rather than restarting or stalling.
        self.assertEqual(enrollment.current_step_id, self.message_step.id)
        self.assertEqual(enrollment.sender_connection_id, new_owner.id)

    def test_acceptance_check_uses_the_inviter_not_the_new_owner(self):
        """The condition node asks C, so a pending invite stays pending."""
        from apps.linkedin_campaigns.services.sequence_engine import evaluate_condition_node

        enrollment = self._enroll(self.account_c, status=LinkedInEnrollmentStatus.CONNECTION_SENT)
        self._record_invite(enrollment, self.account_c)
        self._drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])
        enrollment.refresh_from_db()

        asked = []

        def profile_for(account_id, _slug):
            asked.append(account_id)
            return {'provider_id': 'p1', 'network_distance': 'FIRST_DEGREE'}

        with patch('apps.linkedin_campaigns.services.sequence_engine.Unipile') as unipile:
            client = MagicMock()
            client.get_profile.side_effect = profile_for
            unipile.return_value = client
            outcome = evaluate_condition_node(enrollment, self.invite_step)

        self.assertTrue(outcome)
        self.assertEqual(asked, [self.account_c.unipile_account_id])

    def test_a_lead_c_never_acted_on_is_simply_sent_by_the_new_owner(self):
        enrollment = self._enroll(self.account_c)
        self._drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])
        enrollment.refresh_from_db()
        new_owner = enrollment.sender_connection

        result, client = self._send(enrollment, {'provider_id': 'p1', 'network_distance': 2})

        self.assertEqual(result['status'], 'sent', result)
        client.send_invitation.assert_called_once()
        self.assertEqual(
            client.send_invitation.call_args[0][0], new_owner.unipile_account_id,
        )
        # Having sent the invitation, the new owner now holds the relationship.
        self.assertEqual(relationship_connection(enrollment).id, new_owner.id)


class ReassignmentEntryPointTests(ReassignmentBase):
    def setUp(self):
        super().setUp()
        self.api = APIClient()
        self.user = get_user_model().objects.create_user(
            email='reassign@test.com', password='secretpassword123',
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, role='admin', is_active=True,
        )
        self.api.force_authenticate(user=self.user)
        self.url = f'/api/v1/{self.workspace.id}/linkedin-sequences/{self.sequence.id}/'

    def test_saving_a_smaller_sender_pool_redistributes(self):
        moved = [self._enroll(self.account_c) for _ in range(4)]

        response = self.api.patch(
            self.url,
            {'sender_pool': self._pool(self.account_a, self.account_b)},
            format='json',
        )

        self.assertEqual(response.status_code, 200, response.data)
        for enr in moved:
            enr.refresh_from_db()
            self.assertIn(enr.sender_connection_id, {self.account_a.id, self.account_b.id})

    def test_disconnecting_an_account_redistributes_its_leads(self):
        from apps.linkedin_campaigns.services.connection import disconnect_linkedin_connection

        moved = [self._enroll(self.account_c) for _ in range(4)]

        with patch('apps.linkedin_campaigns.services.connection.Unipile') as unipile:
            unipile.return_value = MagicMock()
            disconnect_linkedin_connection(self.account_c)

        for enr in moved:
            enr.refresh_from_db()
            self.assertIn(enr.sender_connection_id, {self.account_a.id, self.account_b.id})
            self.assertEqual(enr.status, LinkedInEnrollmentStatus.ACTIVE)
            self.assertEqual(enr.current_step_id, self.invite_step.id)

    def test_saving_the_graph_after_removal_keeps_progress_and_history(self):
        enrollment = self._enroll(
            self.account_c, step=self.message_step, status=LinkedInEnrollmentStatus.CONNECTION_SENT
        )
        execution, log = self._record_invite(enrollment, self.account_c)
        history = LinkedInMessageHistory.objects.create(
            workspace=self.workspace,
            lead=enrollment.lead,
            sequence=self.sequence,
            enrollment=enrollment,
            step=self.invite_step,
            sender_connection=self.account_c,
            direction=LinkedInMessageDirection.OUTBOUND,
            action_type='connection_request',
            message_text='Hi',
        )
        self.sequence.dag_graph = {
            'nodes': [
                {'id': 'n1', 'type': 'action', 'data': {'action_type': 'connection_request', 'message_text': 'Hi {first_name}'}},
                {'id': 'n2', 'type': 'action', 'data': {'action_type': 'direct_message', 'message_text': 'Following up'}},
            ],
            'edges': [{'id': 'e1', 'source': 'n1', 'target': 'n2'}],
        }
        self.sequence.save(update_fields=['dag_graph'])

        # Exactly what the campaign screen does on Save: drop the account, then
        # recompile the canvas.
        response = self.api.patch(
            self.url,
            {'sender_pool': self._pool(self.account_a, self.account_b)},
            format='json',
        )
        self.assertEqual(response.status_code, 200, response.data)
        compile_response = self.api.post(f'{self.url}compile-graph/')
        self.assertEqual(compile_response.status_code, 200, compile_response.data)

        enrollment.refresh_from_db()
        execution.refresh_from_db()
        log.refresh_from_db()
        history.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, self.message_step.id)
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.CONNECTION_SENT)
        self.assertNotEqual(enrollment.sender_connection_id, self.account_c.id)
        self.assertEqual(execution.step_id, self.invite_step.id)
        self.assertEqual(execution.sender_connection_id, self.account_c.id)
        self.assertEqual(log.sequence_step_id, self.invite_step.id)
        self.assertEqual(history.step_id, self.invite_step.id)
        self.assertEqual(relationship_connection(enrollment).id, self.account_c.id)
