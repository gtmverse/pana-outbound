"""Multi-message follow-up chains: replies stop one lead, and only that lead.

Shape under test (Message 1 -> Message 2 -> Message 3, wired by explicit edges):

    MESSAGE 1 --> MESSAGE 2 --> MESSAGE 3
"""

from unittest.mock import MagicMock, patch

from django.test import TestCase
from django.utils import timezone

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

CONNECTED_PROFILE = {'provider_id': 'p_conn', 'network_distance': 'FIRST_DEGREE'}


class FollowUpChainTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Followup WS')
        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_followup',
            linkedin_username='followup_sender',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
        )
        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            name='Follow-up Chain',
            status=LinkedInSequenceStatus.ACTIVE,
            stop_on_reply=True,
        )
        self.msg1 = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=1, action_type='message',
            message_text='Message 1',
        )
        self.msg2 = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=2, action_type='message',
            message_text='Message 2',
        )
        self.msg3 = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=3, action_type='message',
            message_text='Message 3',
        )
        self.msg1.next_step_yes = self.msg2
        self.msg1.save()
        self.msg2.next_step_yes = self.msg3
        self.msg2.save()

    def make_lead(self, slug):
        return Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email=f'{slug}@x.com', full_name=slug),
            email=f'{slug}@x.com', first_name=slug,
            linkedin_url=f'https://linkedin.com/in/{slug}', consent_given=True,
        )

    def send(self, enrollment, step):
        """Run one step with the provider stubbed out; returns the sent body or None."""
        enrollment.current_step = step
        enrollment.current_step_order = step.step_order
        enrollment.save(update_fields=['current_step', 'current_step_order'])

        with patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as cls:
            client = MagicMock()
            cls.return_value = client
            client.get_profile.return_value = CONNECTED_PROFILE
            client.start_chat.return_value = {'chat_id': 'c1', 'message_id': 'm1'}
            # No reply unless a test plants one on the send log.
            with patch(
                'apps.linkedin_campaigns.services.reply_detection'
                '.check_linkedin_enrollment_for_reply', return_value=False,
            ):
                result = send_linkedin_sequence_step(enrollment)

        enrollment.refresh_from_db()
        sent = [c for c in client.start_chat.call_args_list]
        return result, (sent[0].args[2] if sent else None)

    def plant_reply(self, enrollment, lead, step):
        """Mark the most recent send as replied to, as the reply sweep would."""
        log = LinkedInSendLog.objects.filter(
            sequence_enrollment=enrollment, sequence_step=step,
            status=LinkedInSendLogStatus.SENT,
        ).first()
        if log is None:
            log = LinkedInSendLog.objects.create(
                workspace_id=self.workspace.id, lead=lead,
                recipient_linkedin_url=lead.linkedin_url,
                sequence_enrollment=enrollment, sequence_step=step,
                sender_connection=self.connection,
                status=LinkedInSendLogStatus.SENT,
                source=LinkedInSendLogSource.SEQUENCE,
                sent_at=timezone.now(),
            )
        log.replied_at = timezone.now()
        log.save(update_fields=['replied_at'])

    # ── TEST 8 ──────────────────────────────────────────────────────────────
    def test_reply_after_message_1_skips_messages_2_and_3(self):
        lead = self.make_lead('reply-after-1')
        enrollment = enroll_lead_in_sequence(self.sequence, lead)

        _, body = self.send(enrollment, self.msg1)
        self.assertEqual(body, 'Message 1')
        self.assertEqual(enrollment.current_step_id, self.msg2.id)

        self.plant_reply(enrollment, lead, self.msg1)

        result, body = self.send(enrollment, self.msg2)
        self.assertEqual(result['reason'], 'lead_replied')
        self.assertIsNone(body, 'Message 2 must not be sent after a reply.')
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.REPLIED)

        # And Message 3 stays unreachable even if a task fires for it.
        result3, body3 = self.send(enrollment, self.msg3)
        self.assertIsNone(body3, 'Message 3 must not be sent after a reply.')

        sent_bodies = list(
            LinkedInSendLog.objects.filter(
                sequence_enrollment=enrollment, status=LinkedInSendLogStatus.SENT,
            ).values_list('sequence_step__message_text', flat=True)
        )
        self.assertEqual(sent_bodies, ['Message 1'])

    # ── TEST 9 ──────────────────────────────────────────────────────────────
    def test_reply_after_message_2_skips_message_3(self):
        lead = self.make_lead('reply-after-2')
        enrollment = enroll_lead_in_sequence(self.sequence, lead)

        _, b1 = self.send(enrollment, self.msg1)
        _, b2 = self.send(enrollment, self.msg2)
        self.assertEqual([b1, b2], ['Message 1', 'Message 2'])
        self.assertEqual(enrollment.current_step_id, self.msg3.id)

        self.plant_reply(enrollment, lead, self.msg2)

        result, b3 = self.send(enrollment, self.msg3)
        self.assertEqual(result['reason'], 'lead_replied')
        self.assertIsNone(b3, 'Message 3 must not be sent after a reply.')
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.REPLIED)

    # ── TEST 10 ─────────────────────────────────────────────────────────────
    def test_no_reply_sends_all_three_in_order(self):
        lead = self.make_lead('never-replies')
        enrollment = enroll_lead_in_sequence(self.sequence, lead)

        _, b1 = self.send(enrollment, self.msg1)
        _, b2 = self.send(enrollment, self.msg2)
        _, b3 = self.send(enrollment, self.msg3)

        self.assertEqual([b1, b2, b3], ['Message 1', 'Message 2', 'Message 3'])
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.COMPLETED)

    # ── TEST 11 ─────────────────────────────────────────────────────────────
    def test_one_lead_replying_does_not_stop_another(self):
        lead_a = self.make_lead('lead-a-replies')
        lead_b = self.make_lead('lead-b-continues')
        enr_a = enroll_lead_in_sequence(self.sequence, lead_a)
        enr_b = enroll_lead_in_sequence(self.sequence, lead_b)

        self.send(enr_a, self.msg1)
        self.send(enr_b, self.msg1)

        self.plant_reply(enr_a, lead_a, self.msg1)

        _, a_body = self.send(enr_a, self.msg2)
        _, b_body = self.send(enr_b, self.msg2)

        self.assertIsNone(a_body, 'Lead A replied and must stop.')
        self.assertEqual(enr_a.status, LinkedInEnrollmentStatus.REPLIED)

        self.assertEqual(b_body, 'Message 2', 'Lead B must continue unaffected.')
        self.assertNotEqual(enr_b.status, LinkedInEnrollmentStatus.REPLIED)

    # ── TEST 12 ─────────────────────────────────────────────────────────────
    def test_duplicate_task_execution_does_not_resend(self):
        """A retried or double-delivered Celery task must not send twice."""
        lead = self.make_lead('double-run')
        enrollment = enroll_lead_in_sequence(self.sequence, lead)

        _, first = self.send(enrollment, self.msg1)
        self.assertEqual(first, 'Message 1')

        # Same task fires again for the same step.
        result, second = self.send(enrollment, self.msg1)

        self.assertIsNone(second, 'The second execution must not re-send.')
        self.assertIn(
            result.get('reason'),
            ('idempotent_duplicate_prevented', 'already_sent'),
            f'Expected an idempotency guard, got {result}',
        )
        self.assertEqual(
            LinkedInStepExecution.objects.filter(
                enrollment=enrollment, step=self.msg1,
                status=LinkedInStepExecutionStatus.SUCCESS,
            ).count(),
            1,
            'Exactly one successful execution should be recorded for Message 1.',
        )


class SequenceDecisionLoggingTests(TestCase):
    """Every branch decision must be reconstructable from the logs alone."""

    def test_log_block_lists_state_branch_and_next_node(self):
        from apps.linkedin_campaigns.services.lead_state import log_sequence_decision

        class _Lead:
            display_name = 'Lead 7'
            email = None
            id = 7

        with self.assertLogs(
            'apps.linkedin_campaigns.services.lead_state', level='INFO'
        ) as captured:
            log_sequence_decision(
                _Lead(),
                step='check_connection',
                connection_state='NOT_CONNECTED',
                branch='NO',
                next_node='connection_request',
                empty_field=None,
            )

        block = captured.output[0]
        for expected in (
            '[LINKEDIN SEQUENCE]',
            'Lead: Lead 7',
            'Step: check_connection',
            'Connection State: NOT_CONNECTED',
            'Branch: NO',
            'Next Node: connection_request',
        ):
            self.assertIn(expected, block)
        self.assertNotIn('Empty Field', block, 'Blank fields should be omitted.')
