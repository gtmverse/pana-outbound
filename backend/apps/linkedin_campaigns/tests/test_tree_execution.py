"""Tree-execution and per-lead state-machine behaviour.

Covers the rules that keep a branching sequence correct: successors come from
explicit graph edges only, an undetermined provider answer is never a branch,
and one lead's outcome never leaks into another's.
"""

from unittest.mock import MagicMock, patch

from django.test import TestCase

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.workspaces.models import Workspace
from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInEnrollmentStatus,
    LinkedInSendLog,
    LinkedInSendLogSource,
    LinkedInSendLogStatus,
    LinkedInSequence,
    LinkedInSequenceStatus,
    LinkedInSequenceStep,
    LinkedInStepExecution,
    LinkedInStepExecutionStatus,
)
from apps.linkedin_campaigns.services.enrollment import enroll_lead_in_sequence
from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step
from apps.linkedin_campaigns.services.unipile_client import UnipileError

CONNECTED_PROFILE = {'provider_id': 'p_conn', 'network_distance': 'FIRST_DEGREE'}
COLD_PROFILE = {'provider_id': 'p_cold', 'network_distance': 'THIRD_DEGREE'}


class _SequenceFixture(TestCase):
    """Builds the campaign shape from the spec.

    CHECK ─connected→ DM
          ─not──────→ CONNECTION REQUEST ─accepted→ DM2
                                         ─pending─→ INMAIL
    """

    def setUp(self):
        self.workspace = Workspace.objects.create(name='Tree WS')
        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_tree',
            linkedin_username='tree_sender',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
        )
        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            name='Tree Sequence',
            status=LinkedInSequenceStatus.ACTIVE,
        )
        self.step_check = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=1, action_type='check_connection',
        )
        self.step_dm = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=2, action_type='message',
            message_text='Hello connected lead',
        )
        self.step_invite = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=3, action_type='connection_request',
            message_text='Lets connect',
        )
        self.step_dm2 = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=4, action_type='message',
            message_text='Thanks for accepting',
        )
        self.step_inmail = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=5, action_type='inmail',
            message_text='Reaching out',
        )
        self.step_check.next_step_yes = self.step_dm
        self.step_check.next_step_no = self.step_invite
        self.step_check.save()
        self.step_invite.next_step_yes = self.step_dm2
        self.step_invite.next_step_no = self.step_inmail
        self.step_invite.save()

    def make_lead(self, slug):
        return Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email=f'{slug}@x.com', full_name=slug),
            email=f'{slug}@x.com',
            first_name=slug,
            linkedin_url=f'https://linkedin.com/in/{slug}',
            consent_given=True,
        )

    def run_step(self, enrollment, step, profile, *, status=None, **client_cfg):
        enrollment.current_step = step
        enrollment.current_step_order = step.step_order
        if status:
            enrollment.status = status
        enrollment.save(update_fields=['current_step', 'current_step_order', 'status'])

        with patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as cls:
            client = MagicMock()
            cls.return_value = client
            client.get_profile.return_value = profile
            client.start_chat.return_value = {'chat_id': 'c1', 'message_id': 'm1'}
            client.send_invitation.return_value = {'invitation_id': 'inv1'}
            client.get_premium_features.return_value = []
            for key, value in client_cfg.items():
                setattr(getattr(client, key), 'side_effect', value)
            result = send_linkedin_sequence_step(enrollment)

        enrollment.refresh_from_db()
        return result, client


class LeafNodeStopsTests(_SequenceFixture):
    """The reported bug: a connected lead received the DM, then the executor ran
    the InMail sitting at a higher step_order that nothing linked to."""

    def test_leaf_direct_message_completes_and_does_not_run_inmail(self):
        enrollment = enroll_lead_in_sequence(self.sequence, self.make_lead('leafy'))

        result, client = self.run_step(enrollment, self.step_dm, CONNECTED_PROFILE)

        self.assertEqual(result['status'], 'sent')
        client.start_chat.assert_called_once()
        self.assertFalse(
            client.start_chat.call_args.kwargs.get('inmail', False),
            'A plain direct message must not be sent as an InMail.',
        )
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.COMPLETED)
        self.assertIsNone(enrollment.next_send_at, 'A finished lead has nothing queued.')
        self.assertNotEqual(
            enrollment.current_step_id, self.step_inmail.id,
            'The InMail belongs to a different branch and must never be reached.',
        )

    def test_direct_message_follows_an_explicitly_configured_edge(self):
        self.step_dm.next_step_yes = self.step_inmail
        self.step_dm.save()
        enrollment = enroll_lead_in_sequence(self.sequence, self.make_lead('wired'))

        result, _ = self.run_step(enrollment, self.step_dm, CONNECTED_PROFILE)

        self.assertEqual(result['status'], 'sent')
        self.assertEqual(enrollment.current_step_id, self.step_inmail.id)
        self.assertNotEqual(enrollment.status, LinkedInEnrollmentStatus.COMPLETED)

    def test_resolve_next_step_ignores_step_order_entirely(self):
        from apps.linkedin_campaigns.services.sequence_engine import resolve_next_step

        # step_dm is a leaf even though steps 3-5 exist after it.
        self.assertIsNone(resolve_next_step(self.step_dm))
        self.assertIsNone(resolve_next_step(self.step_dm, branch_result=True))
        self.assertIsNone(resolve_next_step(self.step_dm, branch_result=False))
        self.assertEqual(resolve_next_step(self.step_check, True).id, self.step_dm.id)
        self.assertEqual(resolve_next_step(self.step_check, False).id, self.step_invite.id)


class UnknownStateTests(_SequenceFixture):
    """A provider failure means UNKNOWN — never NOT_CONNECTED, never a branch."""

    def test_transient_error_sends_nothing_and_preserves_lead_state(self):
        enrollment = enroll_lead_in_sequence(self.sequence, self.make_lead('timeout'))
        status_before = enrollment.status

        result, client = self.run_step(
            enrollment, self.step_check, COLD_PROFILE,
            get_profile=UnipileError(503, 'connect timeout=15'),
        )

        self.assertEqual(result['status'], 'deferred')
        self.assertEqual(result['state'], 'unknown')
        self.assertEqual(enrollment.current_step_id, self.step_check.id)
        self.assertEqual(enrollment.status, status_before)
        self.assertIsNotNone(enrollment.next_send_at)
        client.start_chat.assert_not_called()
        client.send_invitation.assert_not_called()

    def test_transient_error_does_not_consume_a_failure_attempt(self):
        enrollment = enroll_lead_in_sequence(self.sequence, self.make_lead('flaky'))

        for _ in range(4):
            self.run_step(
                enrollment, self.step_check, COLD_PROFILE,
                get_profile=UnipileError(503, 'bad gateway'),
            )

        self.assertNotEqual(enrollment.status, LinkedInEnrollmentStatus.FAILED)
        self.assertEqual(
            LinkedInStepExecution.objects.filter(
                enrollment=enrollment, status=LinkedInStepExecutionStatus.FAILED
            ).count(),
            0,
            'Provider downtime must not retire a lead through the give-up cap.',
        )

    def test_condition_node_returns_none_when_unresolved(self):
        from apps.linkedin_campaigns.services.sequence_engine import evaluate_condition_node

        enrollment = enroll_lead_in_sequence(self.sequence, self.make_lead('unres'))
        self.step_check.step_type = 'condition'
        self.step_check.condition_type = 'is_connected'
        self.step_check.save()

        with patch('apps.linkedin_campaigns.services.sequence_engine.Unipile') as cls:
            client = MagicMock()
            cls.return_value = client
            client.get_profile.side_effect = UnipileError(503, 'timeout')
            result = evaluate_condition_node(enrollment, self.step_check)

        self.assertIsNone(result, 'UNKNOWN must be None, never False.')


class ConnectionRequestStateTests(_SequenceFixture):
    """CASE A / B / C from the spec."""

    def test_case_a_no_previous_request_sends_one(self):
        enrollment = enroll_lead_in_sequence(self.sequence, self.make_lead('fresh'))

        result, client = self.run_step(enrollment, self.step_invite, COLD_PROFILE)

        client.send_invitation.assert_called_once()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.CONNECTION_SENT)
        self.assertEqual(result['status'], 'sent')

    def test_sending_a_request_waits_instead_of_assuming_acceptance(self):
        """After sending, the lead must hold on the invite node. Advancing would
        follow the ACCEPTED branch and message someone who has not connected."""
        enrollment = enroll_lead_in_sequence(self.sequence, self.make_lead('waiter'))

        _, client = self.run_step(enrollment, self.step_invite, COLD_PROFILE)

        client.send_invitation.assert_called_once()
        client.start_chat.assert_not_called()
        self.assertEqual(
            enrollment.current_step_id, self.step_invite.id,
            'The lead must stay on the invite node awaiting a real answer.',
        )
        self.assertNotEqual(enrollment.current_step_id, self.step_dm2.id)
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.CONNECTION_SENT)
        self.assertIsNotNone(
            enrollment.next_send_at, 'An acceptance re-check must be scheduled.',
        )

    def test_leaf_invite_completes_rather_than_waiting_forever(self):
        """An invite with no branches has nothing to wait for."""
        self.step_invite.next_step_yes = None
        self.step_invite.next_step_no = None
        self.step_invite.save()
        enrollment = enroll_lead_in_sequence(self.sequence, self.make_lead('leafinv'))

        _, client = self.run_step(enrollment, self.step_invite, COLD_PROFILE)

        client.send_invitation.assert_called_once()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.COMPLETED)
        self.assertIsNone(enrollment.next_send_at)

    def test_lead_awaiting_acceptance_is_still_dispatchable(self):
        """CONNECTION_SENT was excluded from the beat query, so leads parked on an
        invite were never re-evaluated and the acceptance check could not run."""
        from apps.linkedin_campaigns.models import DISPATCHABLE_ENROLLMENT_STATUSES

        self.assertIn(LinkedInEnrollmentStatus.CONNECTION_SENT, DISPATCHABLE_ENROLLMENT_STATUSES)
        self.assertIn(LinkedInEnrollmentStatus.WAITING, DISPATCHABLE_ENROLLMENT_STATUSES)
        for terminal in (
            LinkedInEnrollmentStatus.REPLIED,
            LinkedInEnrollmentStatus.COMPLETED,
            LinkedInEnrollmentStatus.PAUSED,
            LinkedInEnrollmentStatus.FAILED,
        ):
            self.assertNotIn(terminal, DISPATCHABLE_ENROLLMENT_STATUSES)

    def test_acceptance_recheck_picks_the_branch_from_live_state(self):
        """The parked lead resumes: accepted -> DM, still pending -> InMail."""
        from apps.linkedin_campaigns.services.sequence_engine import evaluate_next_sequence_step

        for slug, profile, expected in (
            ('acc-yes', CONNECTED_PROFILE, self.step_dm2),
            ('acc-no', COLD_PROFILE, self.step_inmail),
        ):
            enrollment = enroll_lead_in_sequence(self.sequence, self.make_lead(slug))
            enrollment.current_step = self.step_invite
            enrollment.current_step_order = self.step_invite.step_order
            enrollment.status = LinkedInEnrollmentStatus.CONNECTION_SENT
            enrollment.next_send_at = None
            enrollment.save()

            with patch('apps.linkedin_campaigns.services.sequence_engine.Unipile') as cls:
                client = MagicMock()
                cls.return_value = client
                client.get_profile.return_value = profile
                evaluate_next_sequence_step(enrollment)

            enrollment.refresh_from_db()
            self.assertEqual(
                enrollment.current_step_id, expected.id,
                f'{slug}: acceptance re-check chose the wrong branch.',
            )

    def test_case_b_pending_request_skips_to_inmail_branch(self):
        enrollment = enroll_lead_in_sequence(self.sequence, self.make_lead('pending'))
        profile = dict(COLD_PROFILE, invitation={'type': 'SENT', 'status': 'PENDING'})

        result, client = self.run_step(enrollment, self.step_invite, profile)

        client.send_invitation.assert_not_called()
        self.assertEqual(result['reason'], 'invitation_already_pending')
        self.assertEqual(enrollment.current_step_id, self.step_inmail.id)

    def test_case_b_uses_local_history_when_profile_omits_invitation(self):
        """A thinner-than-usual payload must not cause a duplicate invite."""
        lead = self.make_lead('recorded')
        enrollment = enroll_lead_in_sequence(self.sequence, lead)
        LinkedInStepExecution.objects.create(
            workspace_id=self.workspace.id, sequence=self.sequence,
            enrollment=enrollment, step=self.step_invite,
            sender_connection=self.connection, attempt_number=1,
            status=LinkedInStepExecutionStatus.SUCCESS,
        )

        result, client = self.run_step(enrollment, self.step_invite, COLD_PROFILE)

        client.send_invitation.assert_not_called()
        self.assertEqual(result['reason'], 'invitation_already_pending')
        self.assertEqual(enrollment.current_step_id, self.step_inmail.id)

    def test_case_c_accepted_since_sending_goes_to_direct_message(self):
        """Request sent yesterday, accepted overnight: take the ACCEPTED branch
        rather than sending a second request."""
        lead = self.make_lead('accepted')
        enrollment = enroll_lead_in_sequence(self.sequence, lead)
        LinkedInStepExecution.objects.create(
            workspace_id=self.workspace.id, sequence=self.sequence,
            enrollment=enrollment, step=self.step_invite,
            sender_connection=self.connection, attempt_number=1,
            status=LinkedInStepExecutionStatus.SUCCESS,
        )

        result, client = self.run_step(enrollment, self.step_invite, CONNECTED_PROFILE)

        client.send_invitation.assert_not_called()
        self.assertEqual(result['reason'], 'already_connected')
        self.assertEqual(
            enrollment.current_step_id, self.step_dm2.id,
            'An accepted request must continue down the ACCEPTED branch.',
        )

    def test_already_invited_error_routes_to_pending_branch(self):
        enrollment = enroll_lead_in_sequence(self.sequence, self.make_lead('raced'))

        result, client = self.run_step(
            enrollment, self.step_invite, COLD_PROFILE,
            send_invitation=UnipileError(422, {
                'type': 'errors/already_invited_recently',
                'detail': 'An invitation has already been sent recently.',
            }),
        )

        self.assertEqual(result['reason'], 'invitation_already_pending')
        self.assertEqual(enrollment.current_step_id, self.step_inmail.id)


class ReplyStopsFollowUpTests(_SequenceFixture):
    """A reply must stop the sequence before the next outbound action, even when
    the follow-up task was queued before the reply arrived."""

    def _sent_log(self, enrollment, lead, replied=False):
        from django.utils import timezone

        return LinkedInSendLog.objects.create(
            workspace_id=self.workspace.id,
            lead=lead,
            recipient_linkedin_url=lead.linkedin_url,
            sequence_enrollment=enrollment,
            sequence_step=self.step_dm,
            sender_connection=self.connection,
            status=LinkedInSendLogStatus.SENT,
            source=LinkedInSendLogSource.SEQUENCE,
            sent_at=timezone.now(),
            replied_at=timezone.now() if replied else None,
        )

    def test_queued_follow_up_is_cancelled_after_a_reply(self):
        lead = self.make_lead('replier')
        enrollment = enroll_lead_in_sequence(self.sequence, lead)
        self._sent_log(enrollment, lead, replied=True)
        scheduled = LinkedInStepExecution.objects.create(
            workspace_id=self.workspace.id, sequence=self.sequence,
            enrollment=enrollment, step=self.step_dm2,
            sender_connection=self.connection, attempt_number=1,
            status=LinkedInStepExecutionStatus.SCHEDULED,
        )

        result, client = self.run_step(enrollment, self.step_dm2, CONNECTED_PROFILE)

        self.assertEqual(result['reason'], 'lead_replied')
        client.start_chat.assert_not_called()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.REPLIED)
        self.assertIsNone(enrollment.next_send_at)

        scheduled.refresh_from_db()
        self.assertEqual(
            scheduled.status, LinkedInStepExecutionStatus.SKIPPED,
            'Future scheduled steps must be cancelled once the lead replies.',
        )

    def test_no_reply_lets_the_follow_up_send(self):
        lead = self.make_lead('quiet')
        enrollment = enroll_lead_in_sequence(self.sequence, lead)
        self._sent_log(enrollment, lead, replied=False)

        with patch(
            'apps.linkedin_campaigns.services.reply_detection'
            '.check_linkedin_enrollment_for_reply', return_value=False,
        ):
            result, client = self.run_step(enrollment, self.step_dm2, CONNECTED_PROFILE)

        self.assertEqual(result['status'], 'sent')
        client.start_chat.assert_called_once()

    def test_reply_check_failure_does_not_block_the_send(self):
        """A broken reply lookup must not stall the sequence; the periodic sweep
        remains the backstop."""
        lead = self.make_lead('checkfail')
        enrollment = enroll_lead_in_sequence(self.sequence, lead)
        self._sent_log(enrollment, lead, replied=False)

        with patch(
            'apps.linkedin_campaigns.services.reply_detection'
            '.check_linkedin_enrollment_for_reply', side_effect=RuntimeError('boom'),
        ):
            result, client = self.run_step(enrollment, self.step_dm2, CONNECTED_PROFILE)

        self.assertEqual(result['status'], 'sent')
        client.start_chat.assert_called_once()


class IndependentLeadStateTests(_SequenceFixture):
    """Ten leads through one campaign must split by their own state alone."""

    def test_six_connected_and_four_cold_leads_split_correctly(self):
        from apps.linkedin_campaigns.services.sequence_engine import evaluate_next_sequence_step

        connected = [self.make_lead(f'conn{i}') for i in range(6)]
        cold = [self.make_lead(f'cold{i}') for i in range(4)]
        enrollments = {
            lead.id: enroll_lead_in_sequence(self.sequence, lead)
            for lead in connected + cold
        }
        cold_ids = {lead.id for lead in cold}

        def profile_for(_account, slug):
            return COLD_PROFILE if slug.startswith('cold') else CONNECTED_PROFILE

        for lead_id, enrollment in enrollments.items():
            with patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as cls:
                client = MagicMock()
                cls.return_value = client
                client.get_profile.side_effect = profile_for
                client.start_chat.return_value = {'chat_id': 'c', 'message_id': 'm'}
                client.send_invitation.return_value = {'invitation_id': 'i'}
                evaluate_next_sequence_step(enrollment)
            enrollment.refresh_from_db()

        for lead_id, enrollment in enrollments.items():
            expected = self.step_invite.id if lead_id in cold_ids else self.step_dm.id
            self.assertEqual(
                enrollment.current_step_id, expected,
                f'Lead {lead_id} took the wrong branch — leads must be independent.',
            )
