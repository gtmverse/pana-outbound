from datetime import timezone as dt_timezone
from datetime import time
from unittest.mock import patch, MagicMock

from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.workspaces.models import Workspace
from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInSequence,
    LinkedInSequenceStatus,
    LinkedInSequenceStep,
    LinkedInSequenceEnrollment,
    LinkedInEnrollmentStatus,
    LinkedInSequenceActionType,
    LinkedInSequenceTriggerType,
    LinkedInSendLog,
    LinkedInSendLogStatus,
    LinkedInUnsubscribe,
)
from apps.linkedin_campaigns.services.audience import build_audience_queryset
from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step
from apps.linkedin_campaigns.services.reply_detection import (
    process_linkedin_sequence_reply_checks,
)


# The Unipile client is mocked, but the code skips all work when no keys are set
# (as in CI), so give it dummy ones.
@override_settings(UNIPILE_DSN="api.unipile.test", UNIPILE_API_KEY="test-key")
class LinkedInCampaignTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='LinkedIn Test WS', slug='li-test')

        # Consented lead with linkedin URL
        self.lead_consented = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='c@ex.com', full_name='John C'),
            email='c@ex.com',
            first_name='John',
            linkedin_url='https://www.linkedin.com/in/john-consented',
            consent_given=True,
        )

        # Non-consented lead with linkedin URL
        self.lead_nocon = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='nc@ex.com', full_name='Jane NC'),
            email='nc@ex.com',
            first_name='Jane',
            linkedin_url='https://www.linkedin.com/in/jane-noconsent',
            consent_given=False,
        )

        # Lead without linkedin URL
        self.lead_no_li = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='noli@ex.com', full_name='Jack NoLI'),
            email='noli@ex.com',
            first_name='Jack',
            consent_given=True,
        )

        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_12345',
            linkedin_username='sender_user',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
        )

    def test_audience_filtering(self):
        """Verify that audience queryset requires consent (when configured) and a LinkedIn URL."""
        qs = build_audience_queryset(self.workspace.id, {}, require_consent=True)
        # Should only match lead_consented
        self.assertEqual(qs.count(), 1)
        self.assertEqual(qs.first().id, self.lead_consented.id)

        # When consent is not required, matches lead_consented and lead_nocon, but not lead_no_li
        qs_no_consent = build_audience_queryset(self.workspace.id, {}, require_consent=False)
        self.assertEqual(qs_no_consent.count(), 2)

    def test_audience_unsubscribe(self):
        """Verify that unsubscribed LinkedIn profiles are excluded from the audience."""
        LinkedInUnsubscribe.objects.create(
            workspace=self.workspace,
            linkedin_url=self.lead_consented.linkedin_url,
        )
        qs = build_audience_queryset(self.workspace.id, {}, require_consent=True)
        self.assertEqual(qs.count(), 0)

    @patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile')
    def test_sequence_enrollment_and_send(self, mock_unipile_class):
        """Test enrolling a lead in a sequence and sending a connection invitation."""
        mock_client = MagicMock()
        mock_unipile_class.return_value = mock_client
        mock_client.get_profile.return_value = {
            'provider_id': 'li_john_consented',
            'network_distance': 2,  # 2nd-degree connection -> connection request
        }
        mock_client.send_invitation.return_value = {
            'invitation_id': 'invite_789',
        }

        sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name='Test Drip',
            status=LinkedInSequenceStatus.ACTIVE,
            sender_connection=self.connection,
            require_consent=True,
            send_window_start=time(0, 0),
            send_window_end=time(23, 59),
        )

        step = LinkedInSequenceStep.objects.create(
            sequence=sequence,
            step_order=1,
            action_type=LinkedInSequenceActionType.INVITE,
            message_text='Please connect, {first_name}!',
        )

        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=sequence,
            lead=self.lead_consented,
            sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE,
            current_step_order=1,
        )

        # Run sequence send logic
        res = send_linkedin_sequence_step(enrollment)
        self.assertEqual(res['status'], 'sent')

        # Verify send log and status update
        log = LinkedInSendLog.objects.first()
        self.assertIsNotNone(log)
        self.assertEqual(log.status, 'sent')
        self.assertEqual(log.unipile_message_id, 'invite_789')

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.COMPLETED)

    @patch('apps.linkedin_campaigns.services.reply_detection.Unipile')
    def test_sequence_reply_checks(self, mock_unipile_class):
        """Test identifying a lead reply in Unipile and marking enrollment as REPLIED."""
        mock_client = MagicMock()
        mock_unipile_class.return_value = mock_client
        
        # Mock profile lookup
        mock_client.get_profile.return_value = {
            'provider_id': 'li_john_consented',
            'network_distance': 1,
        }

        # Mock recent messages where the last message is NOT from sender (reply).
        # Timestamps must straddle our send — a reply is only a reply if it
        # arrived after we reached out.
        now_ms = timezone.now().timestamp() * 1000
        mock_client.list_messages.return_value = [
            {'is_sender': False, 'text': 'Yes, I would love to connect!', 'timestamp': now_ms + 60_000},
            {'is_sender': True, 'text': 'Hi John', 'timestamp': now_ms},
        ]

        sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name='Test Sequence',
            status=LinkedInSequenceStatus.ACTIVE,
            sender_connection=self.connection,
        )

        step = LinkedInSequenceStep.objects.create(
            sequence=sequence,
            step_order=1,
            action_type=LinkedInSequenceActionType.MESSAGE,
            message_text='Hi {first_name}',
        )

        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=sequence,
            lead=self.lead_consented,
            sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE,
            current_step_order=1,
        )

        # Set up a send log that is marked as sent
        log = LinkedInSendLog.objects.create(
            workspace=self.workspace,
            lead=self.lead_consented,
            recipient_linkedin_url=self.lead_consented.linkedin_url,
            sequence_enrollment=enrollment,
            sequence_step=step,
            sender_connection=self.connection,
            unipile_chat_id='chat_777',
            status=LinkedInSendLogStatus.SENT,
            sent_at=timezone.now(),
        )

        # Run reply check task
        res = process_linkedin_sequence_reply_checks(limit=10)
        self.assertEqual(res['stopped'], 1)

        log.refresh_from_db()
        self.assertIsNotNone(log.replied_at)

    def _reply_check_fixture(self):
        """An ACTIVE enrollment with one message already sent."""
        sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name='No-Reply Sequence',
            status=LinkedInSequenceStatus.ACTIVE,
            sender_connection=self.connection,
        )
        step = LinkedInSequenceStep.objects.create(
            sequence=sequence,
            step_order=1,
            action_type=LinkedInSequenceActionType.MESSAGE,
            message_text='Hi {first_name}',
        )
        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=sequence,
            lead=self.lead_consented,
            sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE,
            current_step=step,
            current_step_order=1,
        )
        log = LinkedInSendLog.objects.create(
            workspace=self.workspace,
            lead=self.lead_consented,
            recipient_linkedin_url=self.lead_consented.linkedin_url,
            sequence_enrollment=enrollment,
            sequence_step=step,
            sender_connection=self.connection,
            unipile_chat_id='chat_nr_1',
            status=LinkedInSendLogStatus.SENT,
            sent_at=timezone.now(),
        )
        return enrollment, log

    @patch('apps.linkedin_campaigns.services.reply_detection.Unipile')
    def test_pre_existing_chat_history_is_not_a_reply(self, mock_unipile_class):
        """An inbound message that predates our outreach must not mark REPLIED.

        Regression: leads with any prior conversation on the sending account were
        instantly closed as REPLIED on the first post-send check.
        """
        mock_client = MagicMock()
        mock_unipile_class.return_value = mock_client
        enrollment, log = self._reply_check_fixture()

        old_ms = (timezone.now() - timezone.timedelta(days=30)).timestamp() * 1000
        mock_client.list_messages.return_value = [
            {'is_sender': False, 'text': 'hey, saw your post last month', 'timestamp': old_ms},
        ]

        res = process_linkedin_sequence_reply_checks(limit=10)
        self.assertEqual(res['stopped'], 0)

        enrollment.refresh_from_db()
        log.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.ACTIVE)
        self.assertIsNone(log.replied_at)

    @patch('apps.linkedin_campaigns.services.reply_detection.Unipile')
    def test_message_without_is_sender_is_not_a_reply(self, mock_unipile_class):
        """Entries with no is_sender field (system/event rows) are not replies."""
        mock_client = MagicMock()
        mock_unipile_class.return_value = mock_client
        enrollment, log = self._reply_check_fixture()

        future_ms = (timezone.now() + timezone.timedelta(minutes=5)).timestamp() * 1000
        mock_client.list_messages.return_value = [
            {'text': '', 'event_type': 'MEMBER_JOIN', 'timestamp': future_ms},
        ]

        res = process_linkedin_sequence_reply_checks(limit=10)
        self.assertEqual(res['stopped'], 0)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.ACTIVE)
        self.assertIsNone(log.replied_at)

    @patch('apps.linkedin_campaigns.services.reply_detection.Unipile')
    def test_iso_timestamp_reply_is_detected(self, mock_unipile_class):
        """Unipile also sends ISO-8601 timestamps — those must still parse."""
        mock_client = MagicMock()
        mock_unipile_class.return_value = mock_client
        enrollment, log = self._reply_check_fixture()

        later = timezone.now() + timezone.timedelta(minutes=5)
        mock_client.list_messages.return_value = [
            {'is_sender': 0, 'id': 'm_reply_1', 'text': 'Sure, tell me more',
             'timestamp': later.isoformat()},
        ]

        res = process_linkedin_sequence_reply_checks(limit=10)
        self.assertEqual(res['stopped'], 1)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.REPLIED)

        # The message that stopped the sequence must be visible in the panel,
        # otherwise the lead reads as REPLIED with no reason shown.
        from apps.linkedin_campaigns.models import LinkedInMessageHistory, LinkedInMessageDirection
        history = LinkedInMessageHistory.objects.get(unipile_message_id='m_reply_1')
        self.assertEqual(history.direction, LinkedInMessageDirection.INBOUND)
        self.assertEqual(history.message_text, 'Sure, tell me more')
        self.assertEqual(history.enrollment_id, enrollment.id)

    @patch('apps.linkedin_campaigns.services.reply_detection.Unipile')
    def test_stale_chat_id_is_reresolved(self, mock_unipile_class):
        """A 404 on a dead chat id re-resolves the chat instead of failing forever.

        Removing and re-adding a LinkedIn account in Unipile mints new chat ids, so
        every id stored under the old account 404s on every poll.
        """
        from apps.linkedin_campaigns.services.unipile_client import UnipileError

        mock_client = MagicMock()
        mock_unipile_class.return_value = mock_client
        enrollment, log = self._reply_check_fixture()

        chat_not_found = UnipileError(404, {
            'status': 404, 'type': 'errors/resource_not_found',
            'detail': 'The requested resource were not found. Chat not found',
        })
        later = timezone.now() + timezone.timedelta(minutes=5)
        mock_client.list_messages.side_effect = [
            chat_not_found,
            [{'is_sender': False, 'id': 'm_reply_2', 'text': 'yes lets talk',
              'timestamp': later.isoformat()}],
        ]
        mock_client.get_profile.return_value = {'provider_id': 'prov_lead_1'}
        mock_client.list_chats.return_value = [
            {'id': 'chat_new_1', 'attendees_ids': ['prov_lead_1']},
        ]

        res = process_linkedin_sequence_reply_checks(limit=10)
        self.assertEqual(res['stopped'], 1)

        log.refresh_from_db()
        enrollment.refresh_from_db()
        self.assertEqual(log.unipile_chat_id, 'chat_new_1')
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.REPLIED)

    @patch('apps.linkedin_campaigns.services.reply_detection.Unipile')
    def test_stale_chat_id_without_replacement_is_cleared(self, mock_unipile_class):
        """When no current chat exists, the dead id is dropped and the check is skipped."""
        from apps.linkedin_campaigns.services.unipile_client import UnipileError

        mock_client = MagicMock()
        mock_unipile_class.return_value = mock_client
        enrollment, log = self._reply_check_fixture()

        mock_client.list_messages.side_effect = UnipileError(404, {'detail': 'Chat not found'})
        mock_client.get_profile.return_value = {'provider_id': 'prov_lead_1'}
        mock_client.list_chats.return_value = []

        res = process_linkedin_sequence_reply_checks(limit=10)
        self.assertEqual(res['stopped'], 0)

        log.refresh_from_db()
        enrollment.refresh_from_db()
        self.assertEqual(log.unipile_chat_id, '')
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.ACTIVE)

    @patch('apps.linkedin_campaigns.services.reply_detection.Unipile')
    def test_missing_provider_account_is_skipped_quietly(self, mock_unipile_class):
        """A deleted provider account is skipped, not retried into a traceback."""
        from apps.linkedin_campaigns.models import LinkedInConnectionStatus
        from apps.linkedin_campaigns.services.unipile_client import UnipileError

        mock_client = MagicMock()
        mock_unipile_class.return_value = mock_client
        enrollment, log = self._reply_check_fixture()

        mock_client.list_messages.side_effect = UnipileError(404, {'detail': 'Account not found'})

        res = process_linkedin_sequence_reply_checks(limit=10)
        self.assertEqual(res['stopped'], 0)

        enrollment.refresh_from_db()
        self.connection.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.ACTIVE)
        # The poller only reads — flagging a dead account belongs to the send path
        self.assertEqual(self.connection.status, LinkedInConnectionStatus.CONNECTED)

    def test_webhook_without_is_sender_is_ignored(self):
        """chat_message fires for both directions — a payload that does not say
        it is inbound must never stop a sequence."""
        from apps.linkedin_campaigns.services.webhooks import handle_unipile_webhook_event

        enrollment, log = self._reply_check_fixture()

        res = handle_unipile_webhook_event({
            'event': 'chat_message',
            'account_id': self.connection.unipile_account_id,
            'data': {'chat_id': 'chat_nr_1', 'message_id': 'm1', 'text': 'Hi {first_name}'},
        })
        self.assertEqual(res['status'], 'ignored')

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.ACTIVE)

    def test_react_flow_graph_compilation(self):
        """Test compiling React Flow DAG graph JSON into connected sequence steps."""
        from apps.linkedin_campaigns.services.sequence_engine import compile_react_flow_to_sequence_steps

        sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name='React Flow Sequence',
            status=LinkedInSequenceStatus.DRAFT,
            dag_graph={
                'nodes': [
                    {'id': 'n1', 'type': 'action', 'data': {'action_type': 'invite', 'message_text': 'Connect?'}},
                    {'id': 'n2', 'type': 'delay', 'data': {'delay_days': 1}},
                    {'id': 'n3', 'type': 'condition', 'data': {'condition_type': 'is_connected'}},
                    {'id': 'n4', 'type': 'action', 'data': {'action_type': 'message', 'message_text': 'Thanks for connecting!'}},
                    {'id': 'n5', 'type': 'action', 'data': {'action_type': 'inmail', 'message_text': 'InMail fallback'}},
                ],
                'edges': [
                    {'id': 'e1', 'source': 'n1', 'target': 'n2'},
                    {'id': 'e2', 'source': 'n2', 'target': 'n3'},
                    {'id': 'e3yes', 'source': 'n3', 'target': 'n4', 'sourceHandle': 'yes'},
                    {'id': 'e3no', 'source': 'n3', 'target': 'n5', 'sourceHandle': 'no'},
                ],
            },
        )

        steps = compile_react_flow_to_sequence_steps(sequence)
        self.assertEqual(len(steps), 5)

        cond_step = LinkedInSequenceStep.objects.get(sequence=sequence, node_id='n3')
        self.assertEqual(cond_step.step_type, 'condition')
        self.assertIsNotNone(cond_step.next_step_yes)
        self.assertEqual(cond_step.next_step_yes.node_id, 'n4')
        self.assertIsNotNone(cond_step.next_step_no)
        self.assertEqual(cond_step.next_step_no.node_id, 'n5')

    def test_react_flow_graph_compilation_preserves_send_note(self):
        """Test canvas send_note choice survives graph compilation."""
        from apps.linkedin_campaigns.services.sequence_engine import compile_react_flow_to_sequence_steps

        sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name='Send Note Sequence',
            status=LinkedInSequenceStatus.DRAFT,
            dag_graph={
                'nodes': [
                    {
                        'id': 'n1',
                        'type': 'action',
                        'data': {
                            'action_type': 'connection_request',
                            'message_text': 'Leftover note',
                            'send_note': False,
                        },
                    },
                    {
                        'id': 'n2',
                        'type': 'action',
                        'data': {
                            'action_type': 'connection_request',
                            'message_text': 'Hi there',
                            'send_note': True,
                        },
                    },
                    {
                        'id': 'n3',
                        'type': 'action',
                        'data': {'action_type': 'connection_request', 'message_text': 'Legacy node'},
                    },
                ],
                'edges': [
                    {'id': 'e1', 'source': 'n1', 'target': 'n2'},
                    {'id': 'e2', 'source': 'n2', 'target': 'n3'},
                ],
            },
        )

        compile_react_flow_to_sequence_steps(sequence)

        no_note = LinkedInSequenceStep.objects.get(sequence=sequence, node_id='n1')
        self.assertFalse(no_note.send_note)
        # Note text is dropped so it cannot leak back into the invitation
        self.assertEqual(no_note.message_text, '')

        with_note = LinkedInSequenceStep.objects.get(sequence=sequence, node_id='n2')
        self.assertTrue(with_note.send_note)
        self.assertEqual(with_note.message_text, 'Hi there')

        # Nodes saved before the flag existed keep the historic default
        legacy = LinkedInSequenceStep.objects.get(sequence=sequence, node_id='n3')
        self.assertTrue(legacy.send_note)
        self.assertEqual(legacy.message_text, 'Legacy node')

    def test_unipile_webhook_inbound_reply(self):
        """Test processing inbound message webhook from Unipile."""
        from apps.linkedin_campaigns.services.webhooks import handle_unipile_webhook_event

        sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name='Webhook Sequence',
            status=LinkedInSequenceStatus.ACTIVE,
            sender_connection=self.connection,
        )

        step = LinkedInSequenceStep.objects.create(
            sequence=sequence,
            step_order=1,
            action_type=LinkedInSequenceActionType.MESSAGE,
        )

        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=sequence,
            lead=self.lead_consented,
            sender_connection=self.connection,
            current_step=step,
            status=LinkedInEnrollmentStatus.ACTIVE,
        )

        log = LinkedInSendLog.objects.create(
            workspace=self.workspace,
            lead=self.lead_consented,
            recipient_linkedin_url=self.lead_consented.linkedin_url,
            sequence_enrollment=enrollment,
            sequence_step=step,
            sender_connection=self.connection,
            unipile_chat_id='chat_wh_123',
            status=LinkedInSendLogStatus.SENT,
            sent_at=timezone.now(),
        )

        # Simulate Unipile webhook payload for inbound message
        webhook_payload = {
            'event': 'message_received',
            'account_id': self.connection.unipile_account_id,
            'data': {
                'chat_id': 'chat_wh_123',
                'message_id': 'msg_inbound_999',
                'is_sender': False,
                'text': 'I am interested!',
            },
        }

        res = handle_unipile_webhook_event(webhook_payload)
        self.assertEqual(res['status'], 'processed')
        self.assertEqual(res['stopped_enrollments'], 1)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.REPLIED)
        self.assertIsNone(enrollment.next_send_at)

    def test_webhook_without_chat_id_does_not_misattribute_reply(self):
        """A message_received webhook missing chat_id must NOT fall back to
        'most recently sent message on this connection' — that would stop the
        wrong lead's sequence if multiple leads were messaged recently."""
        from apps.linkedin_campaigns.services.webhooks import handle_unipile_webhook_event

        sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name='Webhook No-ChatId Sequence',
            status=LinkedInSequenceStatus.ACTIVE,
            sender_connection=self.connection,
        )
        step = LinkedInSequenceStep.objects.create(
            sequence=sequence, step_order=1, action_type=LinkedInSequenceActionType.MESSAGE,
        )

        # Two different leads both messaged recently through the same connection.
        other_lead = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='other@ex.com', full_name='Other Lead'),
            email='other@ex.com',
            linkedin_url='https://www.linkedin.com/in/other-lead',
            consent_given=True,
        )
        enrollment_target = LinkedInSequenceEnrollment.objects.create(
            sequence=sequence, lead=self.lead_consented, sender_connection=self.connection,
            current_step=step, status=LinkedInEnrollmentStatus.ACTIVE,
        )
        enrollment_other = LinkedInSequenceEnrollment.objects.create(
            sequence=sequence, lead=other_lead, sender_connection=self.connection,
            current_step=step, status=LinkedInEnrollmentStatus.ACTIVE,
        )
        LinkedInSendLog.objects.create(
            workspace=self.workspace, lead=self.lead_consented,
            recipient_linkedin_url=self.lead_consented.linkedin_url,
            sequence_enrollment=enrollment_target, sequence_step=step, sender_connection=self.connection,
            unipile_chat_id='chat_target', status=LinkedInSendLogStatus.SENT,
            sent_at=timezone.now() - timezone.timedelta(minutes=10),
        )
        # This is the MOST RECENTLY sent log on the connection — the old buggy
        # fallback would have matched the incoming reply to this one instead.
        LinkedInSendLog.objects.create(
            workspace=self.workspace, lead=other_lead,
            recipient_linkedin_url=other_lead.linkedin_url,
            sequence_enrollment=enrollment_other, sequence_step=step, sender_connection=self.connection,
            unipile_chat_id='chat_other', status=LinkedInSendLogStatus.SENT,
            sent_at=timezone.now(),
        )

        # Webhook payload with NO chat_id at all.
        webhook_payload = {
            'event': 'message_received',
            'account_id': self.connection.unipile_account_id,
            'data': {'message_id': 'msg_no_chat', 'is_sender': False, 'text': 'hello'},
        }
        res = handle_unipile_webhook_event(webhook_payload)
        self.assertEqual(res['stopped_enrollments'], 0, "Must not guess which lead this reply belongs to.")

        enrollment_target.refresh_from_db()
        enrollment_other.refresh_from_db()
        self.assertEqual(enrollment_target.status, LinkedInEnrollmentStatus.ACTIVE)
        self.assertEqual(
            enrollment_other.status, LinkedInEnrollmentStatus.ACTIVE,
            "The most-recently-messaged lead must not be wrongly marked REPLIED.",
        )

    def test_relation_added_webhook_matches_action_type_check_connection_step(self):
        """A 'connected' webhook must find enrollments whose current step is an ACTION
        step (action_type='check_connection'), not only pure 'condition'-typed steps —
        the sequence engine's own compiler and defaults produce action-type steps."""
        from unittest.mock import patch
        from apps.linkedin_campaigns.services.webhooks import handle_unipile_webhook_event

        sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name='Relation Added Action-Step Sequence',
            status=LinkedInSequenceStatus.ACTIVE,
            sender_connection=self.connection,
            trigger_type='manual_enrollment',
        )
        step_check = LinkedInSequenceStep.objects.create(
            sequence=sequence, step_order=1, action_type='check_connection',
        )
        step_dm = LinkedInSequenceStep.objects.create(
            sequence=sequence, step_order=2, action_type='direct_message', message_text='Hi',
        )
        step_check.next_step_yes = step_dm
        step_check.save(update_fields=['next_step_yes'])

        target_lead = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='relation@ex.com', full_name='Relation Lead'),
            email='relation@ex.com',
            linkedin_url='https://www.linkedin.com/in/relation-target',
            consent_given=True,
        )
        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=sequence, lead=target_lead, sender_connection=self.connection,
            current_step=step_check, status=LinkedInEnrollmentStatus.ACTIVE,
        )

        webhook_payload = {
            'event': 'relation_added',
            'account_id': self.connection.unipile_account_id,
            'data': {'public_identifier': 'relation-target'},
        }
        with patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as mock_unipile_cls:
            mock_client = mock_unipile_cls.return_value
            mock_client.get_profile.return_value = {'provider_id': 'prov_relation', 'network_distance': 1}
            res = handle_unipile_webhook_event(webhook_payload)

        self.assertEqual(res['evaluated_enrollments'], 1)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, step_dm.id, "Must have branched to the DM step on acceptance.")

    def test_sequence_analytics(self):
        """Test computing analytics data for sequences."""
        from apps.linkedin_campaigns.services.analytics import get_sequence_analytics

        sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name='Analytics Sequence',
            status=LinkedInSequenceStatus.ACTIVE,
        )

        LinkedInSequenceEnrollment.objects.create(
            sequence=sequence,
            lead=self.lead_consented,
            status=LinkedInEnrollmentStatus.REPLIED,
        )

        seq_stats = get_sequence_analytics(sequence)
        self.assertEqual(seq_stats['total_enrolled'], 1)
        self.assertEqual(seq_stats['replied_count'], 1)
        self.assertEqual(seq_stats['reply_rate'], 100.0)

    @patch('apps.linkedin_campaigns.services.sequence_engine.Unipile')
    @patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile')
    def test_start_to_end_sequence_order(self, mock_unipile_send, mock_unipile_seq):
        """Test that a 4-step sequence (check connection, DM1, DM2, DM3) executes from start to end in order."""
        from apps.linkedin_campaigns.services.sequence_engine import evaluate_next_sequence_step
        from apps.linkedin_campaigns.services.enrollment import enroll_lead_in_sequence

        mock_unipile = MagicMock()
        mock_unipile_send.return_value = mock_unipile
        mock_unipile_seq.return_value = mock_unipile
        mock_unipile.get_profile.return_value = {'provider_id': 'prov_john', 'network_distance': 'FIRST'}
        mock_unipile.start_chat.return_value = {'chat_id': 'chat_123', 'message_id': 'msg_123'}

        sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            name='Start to End Sequence',
            status=LinkedInSequenceStatus.ACTIVE,
        )

        step1 = LinkedInSequenceStep.objects.create(
            sequence=sequence,
            step_order=1,
            step_type='action',
            action_type='check_connection',
        )
        step2 = LinkedInSequenceStep.objects.create(
            sequence=sequence,
            step_order=2,
            action_type='message',
            message_text='Direct Message 1',
        )
        step3 = LinkedInSequenceStep.objects.create(
            sequence=sequence,
            step_order=3,
            action_type='message',
            message_text='Direct Message 2',
        )
        step4 = LinkedInSequenceStep.objects.create(
            sequence=sequence,
            step_order=4,
            action_type='message',
            message_text='Direct Message 3',
        )

        step1.next_step_yes = step2
        step1.save()
        step2.next_step_yes = step3
        step2.save()
        step3.next_step_yes = step4
        step3.save()

        enrollment = enroll_lead_in_sequence(sequence, self.lead_consented)
        self.assertEqual(enrollment.current_step.id, step1.id)

        def _slot_arrives(enr):
            """Simulate the beat tick firing once this step's scheduled slot is reached.

            Consecutive sends on one account are deliberately spaced apart, so each
            next step lands in the future; this test covers step ORDERING, so we
            fast-forward to each slot rather than asserting instant back-to-back sends.
            """
            LinkedInSequenceEnrollment.objects.filter(pk=enr.pk).update(next_send_at=timezone.now())
            enr.refresh_from_db()

        # Step 1: CHECK_CONNECTION
        res1 = evaluate_next_sequence_step(enrollment)
        self.assertIn(res1['status'], ['evaluated_condition', 'sent'])
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step.id, step2.id)

        # Step 2: DM1
        _slot_arrives(enrollment)
        res2 = evaluate_next_sequence_step(enrollment)
        self.assertEqual(res2['status'], 'sent')
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step.id, step3.id)

        # Step 3: DM2
        _slot_arrives(enrollment)
        res3 = evaluate_next_sequence_step(enrollment)
        self.assertEqual(res3['status'], 'sent')
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step.id, step4.id)

        # Step 4: DM3
        _slot_arrives(enrollment)
        res4 = evaluate_next_sequence_step(enrollment)
        self.assertEqual(res4['status'], 'sent')
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.COMPLETED)

    def test_account_disconnected_pauses_enrollment(self):
        """Test that execution pauses when account status is disconnected or missing Unipile ID."""
        sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            name="Disconnected Account Test",
            status=LinkedInSequenceStatus.ACTIVE,
        )
        step = LinkedInSequenceStep.objects.create(
            sequence=sequence,
            step_order=1,
            action_type="message",
            message_text="Hello",
        )
        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=sequence,
            lead=self.lead_consented,
            sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE,
            current_step_order=1,
        )

        # Mark connection as disconnected
        self.connection.status = LinkedInConnectionStatus.DISCONNECTED
        self.connection.save()

        res = send_linkedin_sequence_step(enrollment)
        self.assertEqual(res['status'], 'paused')
        self.assertEqual(res['reason'], 'account_disconnected')

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.PAUSED)

    def test_launch_preserves_account_assignment_and_spreads_send_times(self):
        """Launching a campaign must NOT reassign every enrollment to the sequence's
        primary account, and must NOT give every lead the same next_send_at —
        both collapsed multi-account campaigns onto one profile firing in one burst."""
        from datetime import time as dtime
        from rest_framework.test import APIClient
        from django.contrib.auth import get_user_model
        from apps.workspaces.models import WorkspaceMembership
        from apps.linkedin_campaigns.services.enrollment import manual_enroll_leads

        client = APIClient()
        user = get_user_model().objects.create_user(email='launch-test@ex.com', password='password')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=user, role='admin', is_active=True,
        )
        client.force_authenticate(user=user)

        connection_b = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_launch_b',
            linkedin_username='launch_user_b',
            status=LinkedInConnectionStatus.CONNECTED,
        )
        sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            sender_pool=[
                {'connection_id': str(self.connection.id), 'weight': 50},
                {'connection_id': str(connection_b.id), 'weight': 50},
            ],
            name='Launch Preservation Sequence',
            status=LinkedInSequenceStatus.DRAFT,
            trigger_type='manual_enrollment',
            require_consent=False,
            timezone='Asia/Kolkata',
            send_window_start=dtime(9, 0),
            send_window_end=dtime(21, 0),
        )
        LinkedInSequenceStep.objects.create(
            sequence=sequence, step_order=1, action_type='check_connection', is_enabled=True,
        )

        lead_ids = []
        for i in range(5):
            lead = Lead.objects.create(
                workspace=self.workspace,
                person=Person.objects.create(primary_email=f'launch{i}@ex.com', full_name=f'Launch Lead {i}'),
                email=f'launch{i}@ex.com',
                linkedin_url=f'https://www.linkedin.com/in/launch-lead-{i}',
                consent_given=True,
            )
            lead_ids.append(str(lead.id))
        manual_enroll_leads(sequence, lead_ids)

        before = dict(
            LinkedInSequenceEnrollment.objects.filter(sequence=sequence)
            .values_list('lead_id', 'sender_connection_id')
        )
        self.assertEqual(
            len(set(before.values())), 2, 'Precondition: enrollment split across both accounts.'
        )

        url = f'/api/v1/{self.workspace.id}/linkedin-sequences/{sequence.id}/launch/'
        resp = client.post(url, {}, format='json')
        self.assertEqual(resp.status_code, 200, resp.data)

        after = dict(
            LinkedInSequenceEnrollment.objects.filter(sequence=sequence)
            .values_list('lead_id', 'sender_connection_id')
        )
        self.assertEqual(
            after, before,
            'Launch must preserve each lead\'s originally assigned sending account.',
        )

        send_times = list(
            LinkedInSequenceEnrollment.objects.filter(sequence=sequence)
            .values_list('next_send_at', flat=True)
        )
        self.assertEqual(
            len(set(send_times)), len(send_times),
            f'Launch must give each lead its own send slot, got {send_times}',
        )

    def test_single_lead_enrollment_balances_across_sender_pool(self):
        """Leads enrolled one at a time (signal triggers, or any caller that passes no
        explicit account) must still spread across the pool — not all default to the
        sequence's single primary connection."""
        from apps.linkedin_campaigns.services.enrollment import enroll_lead_in_sequence

        connection_b = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_balance_b',
            linkedin_username='balance_user_b',
            status=LinkedInConnectionStatus.CONNECTED,
        )
        sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            sender_pool=[
                {'connection_id': str(self.connection.id), 'weight': 50},
                {'connection_id': str(connection_b.id), 'weight': 50},
            ],
            name='Single Lead Balance Sequence',
            status=LinkedInSequenceStatus.ACTIVE,
            trigger_type='manual_enrollment',
            require_consent=False,
        )
        LinkedInSequenceStep.objects.create(
            sequence=sequence, step_order=1, action_type='check_connection',
        )

        # Enroll 6 leads ONE AT A TIME with no assigned_connection, as the
        # lead_created / lead_status_change signal path does.
        for i in range(6):
            lead = Lead.objects.create(
                workspace=self.workspace,
                person=Person.objects.create(primary_email=f'bal{i}@ex.com', full_name=f'Balance Lead {i}'),
                email=f'bal{i}@ex.com',
                linkedin_url=f'https://www.linkedin.com/in/balance-lead-{i}',
                consent_given=True,
            )
            enroll_lead_in_sequence(sequence, lead, force=True)

        from collections import Counter
        counts = Counter(
            LinkedInSequenceEnrollment.objects.filter(sequence=sequence)
            .values_list('sender_connection_id', flat=True)
        )
        self.assertEqual(
            set(counts.keys()), {self.connection.id, connection_b.id},
            'Both pool accounts must receive leads when enrolling one at a time.',
        )
        self.assertEqual(
            sorted(counts.values()), [3, 3],
            f'Leads must be evenly balanced across the pool, got {dict(counts)}',
        )

    def test_audience_enrollment_distributes_across_sender_pool(self):
        """Enrolling a multi-account 'audience' sequence must actually spread leads across
        every connected account in the pool, not silently collapse everyone onto the
        sequence's single primary connection."""
        from apps.linkedin_campaigns.services.enrollment import enroll_audience_for_sequence

        connection_b = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_67890',
            linkedin_username='sender_user_b',
            status=LinkedInConnectionStatus.CONNECTED,
        )
        sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            sender_pool=[
                {'connection_id': str(self.connection.id), 'weight': 50},
                {'connection_id': str(connection_b.id), 'weight': 50},
            ],
            name="Multi-Account Audience Sequence",
            status=LinkedInSequenceStatus.ACTIVE,
            trigger_type=LinkedInSequenceTriggerType.AUDIENCE,
            # Keep-in-sync off so the leads below stay for the bulk enroll under
            # test; with it on they would be auto-added the moment they're created.
            trigger_conditions={'audience_sync': False},
            require_consent=False,
        )
        LinkedInSequenceStep.objects.create(
            sequence=sequence, step_order=1, action_type="check_connection",
        )

        # Six more consented leads with LinkedIn URLs, on top of self.lead_consented.
        for i in range(6):
            Lead.objects.create(
                workspace=self.workspace,
                person=Person.objects.create(primary_email=f'aud{i}@ex.com', full_name=f'Audience Lead {i}'),
                email=f'aud{i}@ex.com',
                linkedin_url=f'https://www.linkedin.com/in/audience-lead-{i}',
                consent_given=True,
            )

        result = enroll_audience_for_sequence(sequence, audience_filter={})
        # require_consent=False on the sequence, so lead_consented + lead_nocon (both
        # have a LinkedIn URL) are matched too, on top of the 6 new audience leads.
        self.assertEqual(result['enrolled_count'], 8)

        used_connections = set(
            LinkedInSequenceEnrollment.objects.filter(sequence=sequence).values_list(
                'sender_connection_id', flat=True
            )
        )
        self.assertEqual(
            used_connections, {self.connection.id, connection_b.id},
            "Leads must be distributed across BOTH pool accounts, not collapsed onto one.",
        )


class LinkedInCampaignLeadSelectionAPITests(TestCase):
    def setUp(self):
        from rest_framework.test import APIClient
        from django.contrib.auth import get_user_model
        from apps.workspaces.models import WorkspaceMembership

        self.client = APIClient()
        self.user = get_user_model().objects.create_user(
            email='campaign-selection@test.com',
            password='secretpassword123',
        )
        self.workspace = Workspace.objects.create(name='Campaign Selection WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.client.force_authenticate(user=self.user)

        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name="API Test Sequence",
            status=LinkedInSequenceStatus.ACTIVE,
            trigger_type=LinkedInSequenceTriggerType.MANUAL_ENROLLMENT,
        )
        self.step = LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            action_type="message",
            message_text="Hello API",
        )

        self.lead_ok = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='lead1@test.com', full_name='Lead One'),
            email='lead1@test.com',
            first_name='Lead',
            last_name='One',
            company='Test Company',
            linkedin_url='https://linkedin.com/in/lead-one',
            consent_given=True,
        )

        self.lead_no_li = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='lead2@test.com', full_name='Lead Two'),
            email='lead2@test.com',
            first_name='Lead',
            last_name='Two',
            linkedin_url='',
            consent_given=True,
        )

    def test_available_leads_list(self):
        """Test GET /v1/{workspace_id}/linkedin-sequences/{sequence_id}/available-leads/"""
        url = f"/api/v1/{self.workspace.id}/linkedin-sequences/{self.sequence.id}/available-leads/"
        response = self.client.get(url)
        self.assertEqual(response.status_code, status_200 := 200)

        # Handle pagination if DRF paginates the view
        data = response.data.get('results') if isinstance(response.data, dict) and 'results' in response.data else response.data

        # Both leads are returned, because they belong to workspace and are not enrolled yet
        # (available-leads returns all leads for workspace minus enrolled)
        ids = [l['id'] for l in data]
        self.assertIn(str(self.lead_ok.id), ids)
        self.assertIn(str(self.lead_no_li.id), ids)

        # Check fields match requested format
        lead_data = next(l for l in data if l['id'] == str(self.lead_ok.id))
        self.assertEqual(lead_data['name'], 'Lead One')
        self.assertEqual(lead_data['first_name'], 'Lead')
        self.assertEqual(lead_data['last_name'], 'One')
        self.assertEqual(lead_data['company'], 'Test Company')
        self.assertEqual(lead_data['linkedin_url'], 'https://linkedin.com/in/lead-one')
        self.assertEqual(lead_data['email'], 'lead1@test.com')
        self.assertEqual(lead_data['campaign_status'], 'not_selected')

    def test_enrollment_lifecycle(self):
        """Test enrolling leads, selected list, and removing enrollments without deleting the lead record."""
        # 1. Enroll the valid lead
        url_enroll = f"/api/v1/{self.workspace.id}/linkedin-sequences/{self.sequence.id}/enrollments/"
        response = self.client.post(url_enroll, {'lead_ids': [str(self.lead_ok.id), str(self.lead_no_li.id)]}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertIn(str(self.lead_ok.id), response.data['enrolled'])
        # lead_no_li lacks a linkedin URL, so it should be skipped
        self.assertIn(str(self.lead_no_li.id), response.data['skipped'])

        # 2. Check selected-leads list
        url_selected = f"/api/v1/{self.workspace.id}/linkedin-sequences/{self.sequence.id}/selected-leads/"
        response = self.client.get(url_selected)
        self.assertEqual(response.status_code, 200)

        # Handle pagination if DRF paginates the view
        data = response.data.get('results') if isinstance(response.data, dict) and 'results' in response.data else response.data

        self.assertEqual(len(data), 1)
        selected_lead = data[0]
        self.assertEqual(selected_lead['id'], str(self.lead_ok.id))
        self.assertEqual(selected_lead['campaign_status'], 'selected')
        self.assertIn(selected_lead['enrollment_status'], ['active', 'paused'])

        # 3. Check available-leads list now excludes enrolled lead
        url_avail = f"/api/v1/{self.workspace.id}/linkedin-sequences/{self.sequence.id}/available-leads/"
        response = self.client.get(url_avail)
        self.assertEqual(response.status_code, 200)

        # Handle pagination if DRF paginates the view
        data_avail = response.data.get('results') if isinstance(response.data, dict) and 'results' in response.data else response.data

        ids = [l['id'] for l in data_avail]
        self.assertNotIn(str(self.lead_ok.id), ids)
        self.assertIn(str(self.lead_no_li.id), ids)


        # 4. Delete the enrollment
        url_delete = f"/api/v1/{self.workspace.id}/linkedin-sequences/{self.sequence.id}/enrollments/{self.lead_ok.id}/"
        response = self.client.delete(url_delete)
        self.assertEqual(response.status_code, 204)

        # Verify enrollment is gone
        self.assertFalse(LinkedInSequenceEnrollment.objects.filter(sequence=self.sequence, lead=self.lead_ok).exists())

        # Verify original lead record was NOT deleted
        self.assertTrue(Lead.objects.filter(id=self.lead_ok.id).exists())


class LinkedInSequenceExactDateSchedulerTests(TestCase):
    def setUp(self):
        import zoneinfo
        from datetime import datetime
        from apps.linkedin_campaigns.services.sequence_engine import compile_react_flow_to_sequence_steps, advance_enrollment_to_step

        self.workspace = Workspace.objects.create(name='Exact Scheduler WS')
        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_exact_sched',
            linkedin_username='sched_user',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='sched_lead@test.com', full_name='Sched Lead'),
            email='sched_lead@test.com',
            first_name='Sched',
            last_name='Lead',
            linkedin_url='https://linkedin.com/in/sched-lead',
            consent_given=True,
        )
        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            name="Exact Date Sequence",
            status=LinkedInSequenceStatus.ACTIVE,
            timezone="Asia/Kolkata",
        )

        # 4 Steps configured with explicit exact dates & times in Asia/Kolkata timezone
        tz_kolkata = zoneinfo.ZoneInfo("Asia/Kolkata")
        dt1 = datetime(2026, 8, 15, 10, 0, tzinfo=tz_kolkata).astimezone(dt_timezone.utc)
        dt2 = datetime(2026, 8, 15, 10, 15, tzinfo=tz_kolkata).astimezone(dt_timezone.utc)
        dt3 = datetime(2026, 8, 16, 11, 0, tzinfo=tz_kolkata).astimezone(dt_timezone.utc)
        dt4 = datetime(2026, 8, 17, 14, 0, tzinfo=tz_kolkata).astimezone(dt_timezone.utc)

        self.step1 = LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            action_type="check_connection",
            configured_at=dt1,
            scheduled_at=dt1,
            timezone="Asia/Kolkata",
        )
        self.step2 = LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            step_order=2,
            action_type="message",
            message_text="DM 1",
            configured_at=dt2,
            scheduled_at=dt2,
            timezone="Asia/Kolkata",
        )
        self.step3 = LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            step_order=3,
            action_type="message",
            message_text="DM 2",
            configured_at=dt3,
            scheduled_at=dt3,
            timezone="Asia/Kolkata",
        )
        self.step4 = LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            step_order=4,
            action_type="inmail",
            message_text="InMail Final",
            configured_at=dt4,
            scheduled_at=dt4,
            timezone="Asia/Kolkata",
        )

    def test_evening_time_picker_not_shifted_to_next_day(self):
        """Verify picking 7:20 PM (19:20) in sequence flow picker preserves 19:20 today and is NOT shifted to 9 AM next day."""
        from datetime import time as dt_time
        from apps.linkedin_campaigns.services.sequence_engine import compile_react_flow_to_sequence_steps

        # Create sequence with default send window 09:00 - 18:00
        seq = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            name="Evening Time Picker Sequence",
            status=LinkedInSequenceStatus.ACTIVE,
            timezone="Asia/Kolkata",
            send_window_start=dt_time(9, 0),
            send_window_end=dt_time(18, 0),
            dag_graph={
                'nodes': [
                    {
                        'id': 'n1',
                        'type': 'action',
                        'data': {
                            'action_type': 'message',
                            'message_text': 'Evening message',
                            'date': '2026-08-13',
                            'time': '19:20',
                            'timezone': 'Asia/Kolkata',
                        },
                    }
                ],
                'edges': [],
            },
        )

        steps = compile_react_flow_to_sequence_steps(seq)
        self.assertEqual(len(steps), 1)

        step = steps[0]
        # In Kolkata timezone (+5:30), 2026-08-13 19:20 is 13:50 UTC
        self.assertEqual(step.scheduled_at.day, 13)
        self.assertEqual(step.scheduled_at.hour, 13)
        self.assertEqual(step.scheduled_at.minute, 50)

    def test_timezone_aware_utc_conversion(self):
        """Verify 10:00 Asia/Kolkata (+5:30) is stored as 04:30 UTC."""
        self.assertEqual(self.step1.scheduled_at.hour, 4)
        self.assertEqual(self.step1.scheduled_at.minute, 30)

        # Step 2: 10:15 Asia/Kolkata -> 04:45 UTC
        self.assertEqual(self.step2.scheduled_at.hour, 4)
        self.assertEqual(self.step2.scheduled_at.minute, 45)

    def test_step_advancement_same_day_next_day_multi_day(self):
        """Test Step 1 -> Step 2 (same day), Step 2 -> Step 3 (next day), Step 3 -> Step 4 (multi day), Step 4 -> completed."""
        from apps.linkedin_campaigns.services.sequence_engine import advance_enrollment_to_step

        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=self.lead,
            sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE,
            current_step=self.step1,
            current_step_order=1,
            next_send_at=self.step1.scheduled_at,
        )

        # Advance after Step 1 -> current_step becomes Step 2 (same day 10:15)
        advance_enrollment_to_step(enrollment, self.step2)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step.id, self.step2.id)
        self.assertEqual(enrollment.next_send_at, self.step2.scheduled_at)

        # Advance after Step 2 -> current_step becomes Step 3 (next day Aug 16 11:00)
        advance_enrollment_to_step(enrollment, self.step3)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step.id, self.step3.id)
        self.assertEqual(enrollment.next_send_at, self.step3.scheduled_at)

        # Advance after Step 3 -> current_step becomes Step 4 (multi day Aug 17 14:00)
        advance_enrollment_to_step(enrollment, self.step4)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step.id, self.step4.id)
        self.assertEqual(enrollment.next_send_at, self.step4.scheduled_at)

        # Advance after Step 4 -> final step completed
        advance_enrollment_to_step(enrollment, None)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.COMPLETED)
        self.assertIsNone(enrollment.next_send_at)

    def test_delayed_celery_execution_keeps_future_step_schedule(self):
        """If worker runs late at 10:30 when step was scheduled for 10:15, next step STILL uses step 3 scheduled_at, NOT now()."""
        from apps.linkedin_campaigns.services.sequence_engine import advance_enrollment_to_step

        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=self.lead,
            sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE,
            current_step=self.step2,
            current_step_order=2,
            next_send_at=self.step2.scheduled_at,
        )

        # Simulate execution at 10:30 (late)
        advance_enrollment_to_step(enrollment, self.step3, delay_base_time=self.step2.scheduled_at)
        enrollment.refresh_from_db()

        # Must equal Step 3's exact scheduled_at (Aug 16 11:00 Kolkata -> 05:30 UTC), not now()
        self.assertEqual(enrollment.next_send_at, self.step3.scheduled_at)

    def test_campaign_pause_and_resume_preserves_schedule(self):
        """Pausing an enrollment keeps status PAUSED and preserves next_send_at schedule."""
        from apps.linkedin_campaigns.services.enrollment import pause_enrollment, resume_enrollment

        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=self.lead,
            status=LinkedInEnrollmentStatus.ACTIVE,
            current_step=self.step2,
            current_step_order=2,
            next_send_at=self.step2.scheduled_at,
        )

        pause_enrollment(enrollment)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.PAUSED)
        self.assertEqual(enrollment.next_send_at, self.step2.scheduled_at)

        resume_enrollment(enrollment)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.ACTIVE)
        self.assertEqual(enrollment.next_send_at, self.step2.scheduled_at)

    def test_schedule_validation_order_error(self):
        """Test that scheduling Step 2 before Step 1 raises a ValidationError."""
        from django.core.exceptions import ValidationError
        from apps.linkedin_campaigns.services.sequence_engine import validate_sequence_step_schedule

        invalid_step1 = LinkedInSequenceStep(
            sequence=self.sequence,
            step_order=1,
            scheduled_at=self.step2.scheduled_at, # 10:15
        )
        invalid_step2 = LinkedInSequenceStep(
            sequence=self.sequence,
            step_order=2,
            scheduled_at=self.step1.scheduled_at, # 10:00 (earlier than step 1!)
        )

        with self.assertRaises(ValidationError):
            validate_sequence_step_schedule([invalid_step1, invalid_step2])


class LinkedInSequenceActionExecutorAuditTests(TestCase):
    def setUp(self):
        from unittest.mock import patch, MagicMock

        self.workspace = Workspace.objects.create(name='Executor Audit WS')
        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_exec_audit',
            linkedin_username='audit_user',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
        )
        self.lead_not_conn = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='notconn@test.com', full_name='Not Conn'),
            email='notconn@test.com',
            linkedin_url='https://linkedin.com/in/not-conn',
            consent_given=True,
        )
        self.lead_conn = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='conn@test.com', full_name='Conn Lead'),
            email='conn@test.com',
            linkedin_url='https://linkedin.com/in/conn-lead',
            consent_given=True,
        )
        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            name="Action Executor Sequence",
            status=LinkedInSequenceStatus.ACTIVE,
        )

        self.step_check = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=1, action_type="check_connection"
        )
        self.step_connect = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=2, action_type="connection_request", message_text="Hi let's connect"
        )
        self.step_dm = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=3, action_type="direct_message", message_text="Hello DM"
        )
        self.step_inmail = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=4, action_type="inmail", message_text="Hello InMail"
        )

    @patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile')
    def test_direct_message_does_not_silently_become_connect_request(self, mock_unipile_cls):
        """DIRECT_MESSAGE when lead is NOT connected must NOT silently send invitation. Must record SKIPPED."""
        from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step
        from apps.linkedin_campaigns.models import LinkedInStepExecution, LinkedInStepExecutionStatus

        mock_client = mock_unipile_cls.return_value
        mock_client.get_profile.return_value = {
            'provider_id': 'prov_not_conn',
            'network_distance': 2, # 2nd-degree connection (Not 1st-degree)
        }

        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=self.lead_not_conn,
            sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE,
            current_step=self.step_dm,
            current_step_order=3,
        )

        res = send_linkedin_sequence_step(enrollment)
        self.assertEqual(res['status'], 'skipped')
        self.assertEqual(res['reason'], 'not_connected_for_direct_message')

        # Verify send_invitation was NOT called!
        mock_client.send_invitation.assert_not_called()
        mock_client.start_chat.assert_not_called()

        # Verify StepExecution was created with SKIPPED status
        step_exec = LinkedInStepExecution.objects.filter(enrollment=enrollment, step=self.step_dm).first()
        self.assertIsNotNone(step_exec)
        self.assertEqual(step_exec.status, LinkedInStepExecutionStatus.SKIPPED)

    @patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile')
    def test_check_connection_is_read_only_and_does_not_increment_send_limits(self, mock_unipile_cls):
        """CHECK_CONNECTION determines status read-only without calling send_invitation or incrementing send counters."""
        from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step
        from apps.linkedin_campaigns.models import LinkedInStepExecution, LinkedInStepExecutionStatus, LinkedInDailyUsage

        mock_client = mock_unipile_cls.return_value
        mock_client.get_profile.return_value = {
            'provider_id': 'prov_check',
            'network_distance': 1, # 1st-degree connection
        }

        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=self.lead_conn,
            sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE,
            current_step=self.step_check,
            current_step_order=1,
        )

        res = send_linkedin_sequence_step(enrollment)
        self.assertEqual(res['status'], 'sent')
        self.assertEqual(res['action_result']['status'], 'CONNECTED')

        # Verify no messages or invitations were dispatched
        mock_client.send_invitation.assert_not_called()
        mock_client.start_chat.assert_not_called()

        # Verify StepExecution recorded SUCCESS
        step_exec = LinkedInStepExecution.objects.filter(enrollment=enrollment, step=self.step_check).first()
        self.assertIsNotNone(step_exec)
        self.assertEqual(step_exec.status, LinkedInStepExecutionStatus.SUCCESS)
        self.assertEqual(step_exec.provider_request_id, 'prov_check')

        # Verify connection send count & daily usage were NOT incremented for check_connection
        self.connection.refresh_from_db()
        self.assertEqual(self.connection.daily_send_count, 0)

    @patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile')
    def test_idempotency_prevents_duplicate_unipile_calls(self, mock_unipile_cls):
        """If a StepExecution already succeeded for (enrollment, step), subsequent retries MUST NOT call Unipile again."""
        from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step
        from apps.linkedin_campaigns.models import LinkedInStepExecution, LinkedInStepExecutionStatus

        mock_client = mock_unipile_cls.return_value

        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=self.lead_conn,
            sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE,
            current_step=self.step_dm,
            current_step_order=3,
        )

        # Pre-create successful StepExecution
        exec_success = LinkedInStepExecution.objects.create(
            workspace=self.workspace,
            sequence=self.sequence,
            enrollment=enrollment,
            step=self.step_dm,
            sender_connection=self.connection,
            status=LinkedInStepExecutionStatus.SUCCESS,
            attempt_number=1,
            unipile_message_id="msg_existing_123",
        )

        res = send_linkedin_sequence_step(enrollment)
        self.assertEqual(res['status'], 'already_executed')
        self.assertEqual(res['reason'], 'idempotent_duplicate_prevented')
        self.assertEqual(res['execution_id'], str(exec_success.id))

        # Unipile API must NOT have been called!
        mock_client.get_profile.assert_not_called()
        mock_client.start_chat.assert_not_called()

    @patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile')
    def test_message_limit_exhaustion_does_not_block_connection_requests(self, mock_unipile_cls):
        """Account message limit reached must NOT block connection_request sends on the same account —
        each action type has its own independent daily capacity."""
        from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step

        self.connection.message_daily_limit = 1
        self.connection.connection_request_daily_limit = 30
        self.connection.save(update_fields=['message_daily_limit', 'connection_request_daily_limit'])

        mock_client = mock_unipile_cls.return_value
        mock_client.get_profile.return_value = {'provider_id': 'prov_conn', 'network_distance': 1}
        mock_client.start_chat.return_value = {'chat_id': 'chat_1', 'message_id': 'msg_1'}

        dm_enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence, lead=self.lead_conn, sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE, current_step=self.step_dm, current_step_order=3,
        )
        res = send_linkedin_sequence_step(dm_enrollment)
        self.assertEqual(res['status'], 'sent')

        self.connection.refresh_from_db()
        self.assertEqual(self.connection.message_daily_send_count, 1)
        self.assertEqual(self.connection.connection_request_daily_send_count, 0)

        # Message capacity is now exhausted for this account.
        second_lead = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='conn2@test.com', full_name='Conn Lead 2'),
            email='conn2@test.com', linkedin_url='https://linkedin.com/in/conn-lead-2', consent_given=True,
        )
        dm_enrollment_2 = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence, lead=second_lead, sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE, current_step=self.step_dm, current_step_order=3,
        )
        res2 = send_linkedin_sequence_step(dm_enrollment_2)
        self.assertEqual(res2['status'], 'deferred')
        self.assertEqual(res2['reason'], 'account_daily_limit_reached')

        # But a connection_request on the SAME account must still go through — it draws
        # from an entirely independent daily bucket.
        mock_client.get_profile.return_value = {'provider_id': 'prov_not_conn', 'network_distance': 2}
        mock_client.send_invitation.return_value = {'invitation_id': 'inv_1'}
        cr_enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence, lead=self.lead_not_conn, sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE, current_step=self.step_connect, current_step_order=2,
        )
        res3 = send_linkedin_sequence_step(cr_enrollment)
        self.assertEqual(res3['status'], 'sent')

        self.connection.refresh_from_db()
        self.assertEqual(self.connection.connection_request_daily_send_count, 1)

    @patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile')
    def test_daily_limit_shared_across_sequences_on_same_account(self, mock_unipile_cls):
        """Two different sequences ('campaigns') sending through the SAME LinkedIn account must share
        one global per-action-type daily limit — never a separate limit per sequence."""
        from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step

        self.connection.message_daily_limit = 1
        self.connection.save(update_fields=['message_daily_limit'])

        other_sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            name="Second Campaign On Same Account",
            status=LinkedInSequenceStatus.ACTIVE,
        )
        other_step_dm = LinkedInSequenceStep.objects.create(
            sequence=other_sequence, step_order=1, action_type="direct_message", message_text="Hi from campaign 2",
        )

        mock_client = mock_unipile_cls.return_value
        mock_client.get_profile.return_value = {'provider_id': 'prov_conn', 'network_distance': 1}
        mock_client.start_chat.return_value = {'chat_id': 'chat_1', 'message_id': 'msg_1'}

        # Campaign 1 consumes the account's one message slot for today.
        enr_campaign_1 = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence, lead=self.lead_conn, sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE, current_step=self.step_dm, current_step_order=3,
        )
        res1 = send_linkedin_sequence_step(enr_campaign_1)
        self.assertEqual(res1['status'], 'sent')

        # Campaign 2, a different sequence on the SAME account, must be deferred —
        # not allowed its own separate 1-message allowance.
        second_lead = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='conn3@test.com', full_name='Conn Lead 3'),
            email='conn3@test.com', linkedin_url='https://linkedin.com/in/conn-lead-3', consent_given=True,
        )
        enr_campaign_2 = LinkedInSequenceEnrollment.objects.create(
            sequence=other_sequence, lead=second_lead, sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE, current_step=other_step_dm, current_step_order=1,
        )
        res2 = send_linkedin_sequence_step(enr_campaign_2)
        self.assertEqual(res2['status'], 'deferred')
        self.assertEqual(res2['reason'], 'account_daily_limit_reached')

    @patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile')
    def test_provider_account_not_found_disables_connection_and_pauses(self, mock_unipile_cls):
        """A provider 'Account not found' 404 means this LinkedIn account is dead —
        mark the connection non-connected and pause, instead of retrying the same
        404 forever and continuing to assign new leads to it."""
        from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step
        from apps.linkedin_campaigns.services.unipile_client import UnipileError
        from apps.linkedin_campaigns.models import LinkedInConnectionStatus

        mock_client = mock_unipile_cls.return_value
        mock_client.get_profile.side_effect = UnipileError(404, {
            'status': 404, 'type': 'errors/resource_not_found',
            'title': 'Resource not found.',
            'detail': 'The requested resource were not found.Account not found.',
        })

        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence, lead=self.lead_conn, sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE, current_step=self.step_dm, current_step_order=3,
        )
        res = send_linkedin_sequence_step(enrollment)

        self.assertEqual(res['status'], 'paused')
        self.assertEqual(res['reason'], 'account_not_found_at_provider')

        self.connection.refresh_from_db()
        self.assertEqual(
            self.connection.status, LinkedInConnectionStatus.EXPIRED,
            "Dead provider account must stop being treated as connected.",
        )
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.PAUSED)

    @patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile')
    def test_lead_profile_404_does_not_disable_the_sending_account(self, mock_unipile_cls):
        """A 404 for the LEAD's profile (bad/renamed LinkedIn URL) is a per-lead problem —
        it must NOT mark the whole sending account dead."""
        from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step
        from apps.linkedin_campaigns.services.unipile_client import UnipileError
        from apps.linkedin_campaigns.models import LinkedInConnectionStatus

        mock_client = mock_unipile_cls.return_value
        mock_client.get_profile.side_effect = UnipileError(404, {
            'status': 404, 'type': 'errors/resource_not_found',
            'title': 'Resource not found.',
            'detail': 'The requested profile could not be found.',
        })

        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence, lead=self.lead_conn, sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE, current_step=self.step_dm, current_step_order=3,
        )
        res = send_linkedin_sequence_step(enrollment)

        self.assertEqual(res['status'], 'failed')
        self.connection.refresh_from_db()
        self.assertEqual(
            self.connection.status, LinkedInConnectionStatus.CONNECTED,
            "A single lead's bad profile URL must not disable the sending account.",
        )

    @patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile')
    def test_capacity_released_when_provider_call_fails(self, mock_unipile_cls):
        """A reserved daily-capacity unit must be given back if the Unipile call itself fails,
        so a transient provider error doesn't permanently burn a send slot."""
        from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step

        mock_client = mock_unipile_cls.return_value
        mock_client.get_profile.return_value = {'provider_id': 'prov_not_conn', 'network_distance': 2}
        mock_client.send_invitation.side_effect = RuntimeError('Unipile timeout')

        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence, lead=self.lead_not_conn, sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE, current_step=self.step_connect, current_step_order=2,
        )
        res = send_linkedin_sequence_step(enrollment)
        self.assertEqual(res['status'], 'failed')

        self.connection.refresh_from_db()
        self.assertEqual(
            self.connection.connection_request_daily_send_count, 0,
            "Reserved capacity must be released back when the provider call raises.",
        )


class LinkedInCampaignLeadPreservationAuditTests(TestCase):
    """Full 11-step audit testing lead preservation during campaign enrollment creation and removal."""

    def setUp(self):
        from rest_framework.test import APIClient
        from django.contrib.auth import get_user_model
        from apps.workspaces.models import WorkspaceMembership
        User = get_user_model()
        self.client = APIClient()
        self.user = User.objects.create_user(email='preserv@test.com', password='password')
        self.workspace = Workspace.objects.create(name='Preservation WS')
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.user, role='admin', is_active=True)
        self.client.force_authenticate(user=self.user)

        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_preserv',
            linkedin_username='preserv_sender',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
        )

    def test_full_lead_preservation_lifecycle(self):
        """Execute exact 11-step lead preservation audit trail."""
        # 1. Create Lead A
        lead_a = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='lead_a@test.com', full_name='Lead Alpha'),
            email='lead_a@test.com',
            first_name='Lead',
            last_name='Alpha',
            linkedin_url='https://www.linkedin.com/in/lead-alpha',
            consent_given=True,
        )
        self.assertTrue(Lead.objects.filter(id=lead_a.id).exists(), "Step 1: Lead A must exist.")

        # 2. Create LinkedIn campaign (Sequence)
        sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            name="Preservation Audit Campaign",
            status=LinkedInSequenceStatus.ACTIVE,
            trigger_type='manual_enrollment',
        )
        LinkedInSequenceStep.objects.create(
            sequence=sequence, step_order=1, action_type="check_connection"
        )
        self.assertTrue(LinkedInSequence.objects.filter(id=sequence.id).exists(), "Step 2: Campaign must exist.")

        # 3 & 4. Select Lead A and create enrollment via API
        url_enroll = f"/api/v1/{self.workspace.id}/linkedin-sequences/{sequence.id}/enrollments/"
        enroll_response = self.client.post(url_enroll, {'lead_ids': [str(lead_a.id)]}, format='json')
        self.assertIn(enroll_response.status_code, [200, 201], "Step 4: Enrollment API creation must succeed.")

        # 5. Verify Lead A still exists in DB
        self.assertTrue(Lead.objects.filter(id=lead_a.id).exists(), "Step 5: Lead A must still exist in DB after enrollment.")

        # 6. Verify Lead A still appears in normal global Leads API
        url_global_leads = f"/api/v1/{self.workspace.id}/leads/"
        global_leads_resp = self.client.get(url_global_leads)
        self.assertEqual(global_leads_resp.status_code, 200)
        global_data = global_leads_resp.data.get('results') if isinstance(global_leads_resp.data, dict) and 'results' in global_leads_resp.data else global_leads_resp.data
        global_ids = [str(item['id']) for item in global_data]
        self.assertIn(str(lead_a.id), global_ids, "Step 6: Lead A must appear in normal global Leads API after enrollment.")

        # 7. Verify Lead A appears in campaign selected leads API
        url_selected_leads = f"/api/v1/{self.workspace.id}/linkedin-sequences/{sequence.id}/selected-leads/"
        selected_resp = self.client.get(url_selected_leads)
        self.assertEqual(selected_resp.status_code, 200)
        selected_data = selected_resp.data.get('results') if isinstance(selected_resp.data, dict) and 'results' in selected_resp.data else selected_resp.data
        selected_ids = [str(item['id']) for item in selected_data]
        self.assertIn(str(lead_a.id), selected_ids, "Step 7: Lead A must appear in campaign selected leads API.")
        self.assertEqual(selected_data[0]['campaign_status'], 'selected')

        # 8. Remove Lead A from campaign enrollment
        url_remove_enrollment = f"/api/v1/{self.workspace.id}/linkedin-sequences/{sequence.id}/enrollments/{lead_a.id}/"
        remove_resp = self.client.delete(url_remove_enrollment)
        self.assertEqual(remove_resp.status_code, 204, "Step 8: Remove enrollment API must return 204.")

        # 9. Verify enrollment is removed
        self.assertFalse(
            LinkedInSequenceEnrollment.objects.filter(sequence=sequence, lead=lead_a).exists(),
            "Step 9: LinkedInSequenceEnrollment row must be removed."
        )

        # 10. Verify Lead A still exists in DB
        self.assertTrue(Lead.objects.filter(id=lead_a.id).exists(), "Step 10: Lead A must still exist in DB after enrollment removal.")

        # 11. Verify Lead A still appears in normal global Leads API
        global_leads_resp_after = self.client.get(url_global_leads)
        self.assertEqual(global_leads_resp_after.status_code, 200)
        global_data_after = global_leads_resp_after.data.get('results') if isinstance(global_leads_resp_after.data, dict) and 'results' in global_leads_resp_after.data else global_leads_resp_after.data
        global_ids_after = [str(item['id']) for item in global_data_after]
        self.assertIn(str(lead_a.id), global_ids_after, "Step 11: Lead A must still appear in normal global Leads API after enrollment removal.")


class LinkedInBranchingSequenceTests(TestCase):
    """Test tree/branching sequence execution paths for Check Connection & Connect Request."""

    def setUp(self):
        self.workspace = Workspace.objects.create(name='Branching Test WS')
        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_branching_123',
            linkedin_username='branch_sender',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
        )

        # Lead A: 1st-degree connection
        self.lead_a = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='lead_a@branch.com', full_name='Lead A Connected'),
            email='lead_a@branch.com',
            first_name='LeadA',
            linkedin_url='https://linkedin.com/in/lead-a-conn',
            consent_given=True,
        )

        # Lead B: 2nd-degree connection (Not Connected)
        self.lead_b = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='lead_b@branch.com', full_name='Lead B Cold'),
            email='lead_b@branch.com',
            first_name='LeadB',
            linkedin_url='https://linkedin.com/in/lead-b-cold',
            consent_given=True,
        )

        # Sequence:
        # Check Connection
        #   ├── Connected -> Direct Message (Step 2)
        #   └── Not Connected -> Connect Request (Step 3)
        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            name="Tree Branching Sequence",
            status=LinkedInSequenceStatus.ACTIVE,
        )

        self.step_check = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=1, action_type="check_connection"
        )
        self.step_dm = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=2, action_type="message", message_text="Hello connected lead!"
        )
        self.step_connect_req = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=3, action_type="connection_request", message_text="Let's connect!"
        )
        self.step_dm_after_connect = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=4, action_type="message", message_text="Thanks for accepting!"
        )

        # Wire branching links:
        # Check Connection -> Connected (next_step_yes) -> Step DM
        # Check Connection -> Not Connected (next_step_no) -> Step Connect Request
        self.step_check.next_step_yes = self.step_dm
        self.step_check.next_step_no = self.step_connect_req
        self.step_check.save()

        # Connect Request -> Accepted (next_step_yes) -> Step DM After Connect
        self.step_connect_req.next_step_yes = self.step_dm_after_connect
        self.step_connect_req.save()

    @patch('apps.linkedin_campaigns.services.sequence_engine.Unipile')
    @patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile')
    def test_different_leads_take_different_branches(self, mock_unipile_send, mock_unipile_seq):
        """Lead A (Connected) goes to DM. Lead B (Not Connected) goes to Connect Request."""
        from apps.linkedin_campaigns.services.sequence_engine import evaluate_next_sequence_step
        from apps.linkedin_campaigns.services.enrollment import enroll_lead_in_sequence

        mock_client = MagicMock()
        mock_unipile_seq.return_value = mock_client
        mock_unipile_send.return_value = mock_client

        def mock_get_profile(account_id, slug):
            if 'lead-a' in slug:
                return {'provider_id': 'prov_lead_a', 'network_distance': 'FIRST'}
            return {'provider_id': 'prov_lead_b', 'network_distance': 'DISTANCE_2ND'}

        mock_client.get_profile.side_effect = mock_get_profile
        mock_client.start_chat.return_value = {'chat_id': 'chat_a', 'message_id': 'msg_a'}
        mock_client.send_invitation.return_value = {'invitation_id': 'inv_b'}

        # Enroll both leads
        enr_a = enroll_lead_in_sequence(self.sequence, self.lead_a)
        enr_b = enroll_lead_in_sequence(self.sequence, self.lead_b)

        # Evaluate Step 1 for Lead A (Connected)
        res_a1 = evaluate_next_sequence_step(enr_a)
        enr_a.refresh_from_db()
        # Lead A should advance to Step DM (step 2) and NOT step_connect_req
        self.assertEqual(enr_a.current_step.id, self.step_dm.id)

        # Evaluate Step 1 for Lead B (Not Connected)
        res_b1 = evaluate_next_sequence_step(enr_b)
        enr_b.refresh_from_db()
        # Lead B should advance to Step Connect Request (step 3) and NOT step_dm
        self.assertEqual(enr_b.current_step.id, self.step_connect_req.id)

        # Each lead's next action is deliberately spaced into the future, so
        # fast-forward to its slot — this test covers per-lead BRANCHING, not timing.
        def _slot_arrives(enr):
            LinkedInSequenceEnrollment.objects.filter(pk=enr.pk).update(next_send_at=timezone.now())
            enr.refresh_from_db()

        # Execute next step for Lead A -> DM sent
        _slot_arrives(enr_a)
        res_a2 = evaluate_next_sequence_step(enr_a)
        self.assertEqual(res_a2['status'], 'sent')
        mock_client.start_chat.assert_called_once()

        # Execute next step for Lead B -> Connection request sent
        _slot_arrives(enr_b)
        res_b2 = evaluate_next_sequence_step(enr_b)
        self.assertEqual(res_b2['status'], 'sent')
        mock_client.send_invitation.assert_called_once()

    @patch('apps.linkedin_campaigns.services.sequence_engine.Unipile')
    def test_connect_request_accepted_branch(self, mock_unipile_cls):
        """Lead B sends connection request, then accepts invitation -> advances to Accepted branch."""
        from apps.linkedin_campaigns.services.sequence_engine import evaluate_next_sequence_step

        mock_client = mock_unipile_cls.return_value
        # Profile initially returns 1st-degree connection (accepted)
        mock_client.get_profile.return_value = {'provider_id': 'prov_lead_b', 'network_distance': 'FIRST'}

        enr_b = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=self.lead_b,
            sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.CONNECTION_SENT,
            current_step=self.step_connect_req,
            current_step_order=3,
        )

        res = evaluate_next_sequence_step(enr_b)
        self.assertEqual(res['status'], 'accepted')

        enr_b.refresh_from_db()
        self.assertEqual(enr_b.status, LinkedInEnrollmentStatus.CONNECTED)
        self.assertEqual(enr_b.current_step.id, self.step_dm_after_connect.id)

    def test_balanced_lead_distribution(self):
        """Test lead distribution math across multiple connected accounts."""
        from apps.linkedin_campaigns.services.sender_pool import distribute_leads_to_accounts

        conn1 = MagicMock(id='c1')
        conn2 = MagicMock(id='c2')
        conn3 = MagicMock(id='c3')
        conn4 = MagicMock(id='c4')

        # Test 100 leads across 4 accounts -> 25 each
        leads_100 = [MagicMock(id=f'l_{i}') for i in range(100)]
        assignments_100 = distribute_leads_to_accounts(leads_100, [conn1, conn2, conn3, conn4])
        counts_100 = {}
        for _, c in assignments_100:
            counts_100[c.id] = counts_100.get(c.id, 0) + 1
        self.assertEqual(list(counts_100.values()), [25, 25, 25, 25])

        # Test 103 leads across 4 accounts -> 26, 26, 26, 25
        leads_103 = [MagicMock(id=f'l_{i}') for i in range(103)]
        assignments_103 = distribute_leads_to_accounts(leads_103, [conn1, conn2, conn3, conn4])
        counts_103 = {}
        for _, c in assignments_103:
            counts_103[c.id] = counts_103.get(c.id, 0) + 1
        self.assertEqual(list(counts_103.values()), [26, 26, 26, 25])

    @patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile')
    def test_connect_request_without_note(self, mock_unipile_cls):
        """Test connection request without note calls Unipile with message=None."""
        from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step

        mock_client = mock_unipile_cls.return_value
        mock_client.get_profile.return_value = {'provider_id': 'prov_lead_b', 'network_distance': '2ND'}
        mock_client.send_invitation.return_value = {'invitation_id': 'inv_123'}

        # Configure step without note
        self.step_connect_req.send_note = False
        self.step_connect_req.message_text = ''
        self.step_connect_req.save()

        enr = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=self.lead_b,
            sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE,
            current_step=self.step_connect_req,
            current_step_order=3,
        )

        res = send_linkedin_sequence_step(enr)
        self.assertEqual(res['status'], 'sent')
        # Assert message argument passed to send_invitation was None
        mock_client.send_invitation.assert_called_once_with(
            self.connection.unipile_account_id, 'prov_lead_b', None
        )


# The Unipile client is mocked, but the code skips all work when no keys are set
# (as in CI), so give it dummy ones.
@override_settings(UNIPILE_DSN="api.unipile.test", UNIPILE_API_KEY="test-key")
class TestProgressiveTimeSplitScheduling(TestCase):
    """Test suite verifying progressive time-split scheduling across send windows, daily limits, and accounts."""

    def setUp(self):
        from datetime import time
        from apps.workspaces.models import Workspace
        from apps.leads.models.lead import Lead
        from apps.linkedin_campaigns.models import (
            LinkedInConnection,
            LinkedInConnectionStatus,
            LinkedInSequence,
            LinkedInSequenceStep,
            LinkedInSequenceStatus,
        )

        self.workspace = Workspace.objects.create(name="Progressive Test WS")
        self.connection_a = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id="acc_a",
            linkedin_username="account_a",
            status=LinkedInConnectionStatus.CONNECTED,
            daily_send_limit=100,
        )
        self.connection_b = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id="acc_b",
            linkedin_username="account_b",
            status=LinkedInConnectionStatus.CONNECTED,
            daily_send_limit=100,
        )
        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection_a,
            name="Progressive Sequence",
            status=LinkedInSequenceStatus.DRAFT,  # Keep as draft so signals don't auto-enroll leads
            trigger_type="manual_enrollment",
            send_window_start=time(9, 0),
            send_window_end=time(17, 0),
            send_days=["mon", "tue", "wed", "thu", "fri"],
            timezone="UTC",
            daily_limit=100,
        )
        self.step_dm = LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            action_type="direct_message",
            message_text="Hello [FIRST_NAME]",
            is_enabled=True,
        )

    def test_case_1_twenty_five_messages_distinct_timestamps(self):
        """Case 1: 1 account, 25 messages, 09:00-17:00 -> 25 distinct scheduled times."""
        from apps.linkedin_campaigns.services.progressive_scheduler import calculate_progressive_timestamps
        from datetime import time, date, datetime
        import zoneinfo

        timestamps = calculate_progressive_timestamps(
            count=25,
            send_window_start=time(9, 0),
            send_window_end=time(17, 0),
            allowed_weekdays={0, 1, 2, 3, 4},
            timezone_name="UTC",
            base_datetime=datetime(2026, 8, 17, 8, 0, tzinfo=zoneinfo.ZoneInfo("UTC")),  # Monday 08:00
            daily_limit=100,
        )

        self.assertEqual(len(timestamps), 25)
        # All timestamps must be unique
        unique_ts = set(timestamps)
        self.assertEqual(len(unique_ts), 25, "All 25 calculated timestamps must be distinct.")

        # All timestamps must be strictly within 09:00 - 17:00
        for ts in timestamps:
            self.assertGreaterEqual(ts.time(), time(9, 0))
            self.assertLessEqual(ts.time(), time(17, 0))

    def test_case_2_hundred_actions_daily_limit(self):
        """Case 2: 100 actions distributed across 8-hour send window."""
        from apps.linkedin_campaigns.services.progressive_scheduler import calculate_progressive_timestamps
        from datetime import time, datetime
        import zoneinfo

        timestamps = calculate_progressive_timestamps(
            count=100,
            send_window_start=time(9, 0),
            send_window_end=time(17, 0),
            allowed_weekdays={0, 1, 2, 3, 4},
            timezone_name="UTC",
            base_datetime=datetime(2026, 8, 17, 8, 0, tzinfo=zoneinfo.ZoneInfo("UTC")),
            daily_limit=100,
        )

        self.assertEqual(len(timestamps), 100)
        self.assertEqual(len(set(timestamps)), 100, "All 100 timestamps must be distinct.")

    def test_case_3_daily_limit_spillover_next_day(self):
        """Case 3: 150 actions with daily limit 100 -> 100 today, 50 next valid send day."""
        from apps.linkedin_campaigns.services.progressive_scheduler import calculate_progressive_timestamps
        from datetime import time, datetime
        import zoneinfo

        timestamps = calculate_progressive_timestamps(
            count=150,
            send_window_start=time(9, 0),
            send_window_end=time(17, 0),
            allowed_weekdays={0, 1, 2, 3, 4},
            timezone_name="UTC",
            base_datetime=datetime(2026, 8, 17, 8, 0, tzinfo=zoneinfo.ZoneInfo("UTC")),  # Monday
            daily_limit=100,
        )

        self.assertEqual(len(timestamps), 150)
        day_1_dates = [ts.date() for ts in timestamps[:100]]
        day_2_dates = [ts.date() for ts in timestamps[100:]]

        self.assertTrue(all(d == day_1_dates[0] for d in day_1_dates), "First 100 actions scheduled for Day 1.")
        self.assertTrue(all(d == day_2_dates[0] for d in day_2_dates), "Remaining 50 actions scheduled for Day 2.")
        self.assertNotEqual(day_1_dates[0], day_2_dates[0], "Day 2 must be on next valid campaign day.")

    def test_case_4_all_action_types_spaced(self):
        """Case 4: Spacing mechanism applies to CONNECT_REQUEST, MESSAGE, and INMAIL."""
        from datetime import time
        from apps.workspaces.models import Workspace
        from apps.leads.models.lead import Lead, Person
        from apps.linkedin_campaigns.models import LinkedInConnection, LinkedInConnectionStatus, LinkedInSequence, LinkedInSequenceStep, LinkedInSequenceStatus
        from apps.linkedin_campaigns.services.enrollment import enroll_lead_in_sequence
        from apps.linkedin_campaigns.services.progressive_scheduler import reschedule_sequence_enrollments_progressively

        ws4 = Workspace.objects.create(name="WS 4")
        conn4 = LinkedInConnection.objects.create(workspace=ws4, unipile_account_id="acc4", status=LinkedInConnectionStatus.CONNECTED)
        seq4 = LinkedInSequence.objects.create(
            workspace=ws4,
            sender_connection=conn4,
            name="Sequence 4",
            status=LinkedInSequenceStatus.ACTIVE,
            trigger_type="manual_enrollment",
            send_window_start=time(9, 0),
            send_window_end=time(17, 0),
            timezone="UTC",
        )
        LinkedInSequenceStep.objects.create(sequence=seq4, step_order=1, action_type="direct_message", message_text="Hi", is_enabled=True)

        leads = []
        for i in range(10):
            l = Lead.objects.create(
                workspace=ws4,
                person=Person.objects.create(primary_email=f"action_lead_{i}@test.com", full_name=f"Lead{i}"),
                email=f"action_lead_{i}@test.com",
                first_name=f"Lead{i}",
                linkedin_url=f"https://linkedin.com/in/lead-{i}",
                consent_given=True,
            )
            enroll_lead_in_sequence(seq4, l, force=True, assigned_connection=conn4)
            leads.append(l)

        reschedule_sequence_enrollments_progressively(seq4)

        enrollments = seq4.enrollments.order_by("next_send_at")
        schedules = [e.next_send_at for e in enrollments]
        self.assertEqual(len(schedules), 10)
        self.assertEqual(len(set(schedules)), 10, "All 10 enrollments must receive distinct next_send_at schedules.")

    def test_case_5_multi_account_independent_staggering(self):
        """Case 5: 2 accounts independently space their assigned leads."""
        from datetime import time
        from apps.workspaces.models import Workspace
        from apps.leads.models.lead import Lead, Person
        from apps.linkedin_campaigns.models import LinkedInConnection, LinkedInConnectionStatus, LinkedInSequence, LinkedInSequenceStep, LinkedInSequenceStatus
        from apps.linkedin_campaigns.services.enrollment import enroll_lead_in_sequence
        from apps.linkedin_campaigns.services.progressive_scheduler import reschedule_sequence_enrollments_progressively

        ws5 = Workspace.objects.create(name="WS 5")
        conn5_a = LinkedInConnection.objects.create(workspace=ws5, unipile_account_id="acc5_a", status=LinkedInConnectionStatus.CONNECTED, daily_send_limit=100)
        conn5_b = LinkedInConnection.objects.create(workspace=ws5, unipile_account_id="acc5_b", status=LinkedInConnectionStatus.CONNECTED, daily_send_limit=100)
        seq5 = LinkedInSequence.objects.create(
            workspace=ws5,
            sender_connection=conn5_a,
            name="Sequence 5",
            status=LinkedInSequenceStatus.ACTIVE,
            trigger_type="manual_enrollment",
            send_window_start=time(9, 0),
            send_window_end=time(17, 0),
            timezone="UTC",
        )
        LinkedInSequenceStep.objects.create(sequence=seq5, step_order=1, action_type="direct_message", message_text="Hi", is_enabled=True)

        for i in range(10):
            l_a = Lead.objects.create(
                workspace=ws5,
                person=Person.objects.create(primary_email=f"multi_a_{i}@test.com", full_name=f"LeadA{i}"),
                email=f"multi_a_{i}@test.com",
                linkedin_url=f"https://linkedin.com/in/multi-a-{i}",
                consent_given=True,
            )
            l_b = Lead.objects.create(
                workspace=ws5,
                person=Person.objects.create(primary_email=f"multi_b_{i}@test.com", full_name=f"LeadB{i}"),
                email=f"multi_b_{i}@test.com",
                linkedin_url=f"https://linkedin.com/in/multi-b-{i}",
                consent_given=True,
            )
            enroll_lead_in_sequence(seq5, l_a, force=True, assigned_connection=conn5_a)
            enroll_lead_in_sequence(seq5, l_b, force=True, assigned_connection=conn5_b)

        reschedule_sequence_enrollments_progressively(seq5)

        schedules_a = list(seq5.enrollments.filter(sender_connection=conn5_a).values_list("next_send_at", flat=True))
        schedules_b = list(seq5.enrollments.filter(sender_connection=conn5_b).values_list("next_send_at", flat=True))

        self.assertEqual(len(schedules_a), 10)
        self.assertEqual(len(schedules_b), 10)
        self.assertEqual(len(set(schedules_a)), 10, "Account A schedules must be distinct.")
        self.assertEqual(len(set(schedules_b)), 10, "Account B schedules must be distinct.")
        self.assertNotEqual(schedules_a, schedules_b, "Account A and B schedules must be independently staggered.")

    def test_case_6_celery_non_burst_execution(self):
        """Case 6: Celery worker only dispatches enrollments whose next_send_at <= now."""
        from datetime import time, timedelta
        from apps.workspaces.models import Workspace
        from apps.leads.models.lead import Lead, Person
        from apps.linkedin_campaigns.models import LinkedInConnection, LinkedInConnectionStatus, LinkedInSequence, LinkedInSequenceStep, LinkedInSequenceStatus
        from apps.linkedin_campaigns.services.enrollment import enroll_lead_in_sequence
        from apps.linkedin_campaigns.tasks import process_due_linkedin_sequence_enrollments
        from django.utils import timezone

        ws6 = Workspace.objects.create(name="WS 6")
        conn6 = LinkedInConnection.objects.create(workspace=ws6, unipile_account_id="acc6", status=LinkedInConnectionStatus.CONNECTED)
        seq6 = LinkedInSequence.objects.create(
            workspace=ws6,
            sender_connection=conn6,
            name="Sequence 6",
            status=LinkedInSequenceStatus.ACTIVE,
            trigger_type="manual_enrollment",
            send_window_start=time(9, 0),
            send_window_end=time(17, 0),
            timezone="UTC",
        )
        LinkedInSequenceStep.objects.create(sequence=seq6, step_order=1, action_type="direct_message", message_text="Hi", is_enabled=True)

        now = timezone.now()
        l_past = Lead.objects.create(
            workspace=ws6,
            person=Person.objects.create(primary_email="past@test.com", full_name="Past Lead"),
            email="past@test.com",
            linkedin_url="https://linkedin.com/in/past",
            consent_given=True,
        )
        l_future = Lead.objects.create(
            workspace=ws6,
            person=Person.objects.create(primary_email="future@test.com", full_name="Future Lead"),
            email="future@test.com",
            linkedin_url="https://linkedin.com/in/future",
            consent_given=True,
        )

        enr_past = enroll_lead_in_sequence(seq6, l_past, force=True)
        enr_future = enroll_lead_in_sequence(seq6, l_future, force=True)

        enr_past.next_send_at = now - timedelta(minutes=5)
        enr_past.save()

        enr_future.next_send_at = now + timedelta(hours=2)
        enr_future.save()

        res = process_due_linkedin_sequence_enrollments()
        self.assertEqual(res["processed"], 1, "Celery task must process ONLY 1 due enrollment (next_send_at <= now).")

        enr_future.refresh_from_db()
        self.assertFalse(enr_future.is_processing, "Future scheduled enrollment must NOT be processed early.")

    def test_case_7_cadence_enforced_after_pending_queue_drains(self):
        """Once every currently-pending action of a type finishes, the NEXT one of that
        type must still respect the account's spacing interval from the last one —
        not get scheduled for 'now' just because nothing is left in the pending queue.
        This is what prevents a queue drain from re-triggering a back-to-back burst."""
        from datetime import datetime, timedelta
        import zoneinfo
        from apps.linkedin_campaigns.services.progressive_scheduler import get_next_slot_for_account
        from apps.linkedin_campaigns.models import (
            LinkedInStepExecution, LinkedInStepExecutionStatus,
            LinkedInSequenceEnrollment, LinkedInEnrollmentStatus,
            LinkedInSequence, LinkedInSequenceStatus,
        )

        # setUp keeps self.sequence in DRAFT to avoid auto-enrollment signals
        # elsewhere in this test class; the cadence lookback only considers
        # active/running sequences, so mark it active for this check only.
        LinkedInSequence.objects.filter(pk=self.sequence.pk).update(status=LinkedInSequenceStatus.ACTIVE)

        lead = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='cadence@test.com', full_name='Cadence Lead'),
            email='cadence@test.com',
            linkedin_url='https://linkedin.com/in/cadence-lead',
            consent_given=True,
        )
        # This enrollment already completed — its next_send_at has been cleared to
        # None, so it no longer shows up in any "pending" query.
        completed_enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence, lead=lead, sender_connection=self.connection_a,
            status=LinkedInEnrollmentStatus.COMPLETED, current_step=self.step_dm,
            next_send_at=None,
        )
        last_sent = datetime(2026, 8, 17, 10, 0, tzinfo=zoneinfo.ZoneInfo("UTC"))  # Monday 10:00
        LinkedInStepExecution.objects.create(
            workspace=self.workspace, sequence=self.sequence, enrollment=completed_enrollment,
            step=self.step_dm, sender_connection=self.connection_a,
            scheduled_at=last_sent, status=LinkedInStepExecutionStatus.SUCCESS,
        )

        # A brand new lead becomes eligible just 5 seconds later, with nothing else
        # pending in the direct_message queue on this account.
        earliest_eligible = last_sent + timedelta(seconds=5)
        slot = get_next_slot_for_account(
            self.connection_a.id, self.sequence, earliest_eligible, action_type='direct_message',
        )

        gap_seconds = (slot - last_sent).total_seconds()
        self.assertGreater(
            gap_seconds, 600,
            "New action must still be spaced out from the last one on this account/type, "
            "not scheduled immediately just because the pending queue is empty.",
        )

    def test_automatic_window_interval_calculation(self):
        """Test automatic interval calculation: 6 messages in 10:00-11:00 window -> spaced ~10 mins apart."""
        from datetime import time, datetime
        import zoneinfo
        from apps.linkedin_campaigns.services.progressive_scheduler import calculate_progressive_timestamps

        timestamps = calculate_progressive_timestamps(
            count=6,
            send_window_start=time(10, 0),
            send_window_end=time(11, 0),
            allowed_weekdays={0, 1, 2, 3, 4, 5, 6},
            timezone_name="UTC",
            daily_limit=50,
            # Fixed to before the window: this test asserts the FIRST slot lands
            # exactly at window-start, which only holds when "now" hasn't already
            # entered the window (see the mid-window anchoring behavior — enrolling
            # after window-start correctly anchors to "now" instead, which is
            # covered by other tests). Without this, the test flakes depending on
            # what the real wall-clock UTC time happens to be when it runs.
            base_datetime=datetime(2026, 8, 17, 8, 0, tzinfo=zoneinfo.ZoneInfo("UTC")),
        )

        self.assertEqual(len(timestamps), 6)
        self.assertEqual(len(set(timestamps)), 6)

        # First message at ~10:00, last message at ~10:50
        self.assertEqual(timestamps[0].strftime("%H:%M"), "10:00")
        self.assertEqual(timestamps[-1].strftime("%H:%M"), "10:50")

    def test_automatic_spillover_with_account_limit(self):
        """Test automatic next-day spillover when count exceeds global account daily limit: 60 messages, daily limit = 50."""
        from datetime import time
        from apps.linkedin_campaigns.services.progressive_scheduler import calculate_progressive_timestamps

        timestamps = calculate_progressive_timestamps(
            count=60,
            send_window_start=time(10, 0),
            send_window_end=time(11, 0),
            allowed_weekdays={0, 1, 2, 3, 4, 5, 6},
            timezone_name="UTC",
            daily_limit=50,
        )

        self.assertEqual(len(timestamps), 60)
        day_1 = [ts for ts in timestamps if ts.date() == timestamps[0].date()]
        day_2 = [ts for ts in timestamps if ts.date() > timestamps[0].date()]

        self.assertEqual(len(day_1), 50, "Day 1 must contain exactly 50 messages due to account daily limit.")
        self.assertEqual(len(day_2), 10, "Day 2 must contain the remaining 10 messages.")


class LinkedInConnectionAttemptTests(TestCase):
    """New 'Connect LinkedIn' flow: account only becomes CONNECTED once Unipile's
    notify_url callback confirms the user approved the mobile notification —
    never optimistically when the hosted-auth link is merely generated."""

    def setUp(self):
        self.workspace = Workspace.objects.create(name='Connection Attempt WS')
        from django.contrib.auth import get_user_model
        self.user = get_user_model().objects.create_user(
            email='connattempt@test.com', password='password',
        )

    @patch('apps.linkedin_campaigns.services.connection.Unipile')
    def test_start_auth_creates_pending_attempt_not_a_connection(self, mock_unipile_cls):
        from apps.linkedin_campaigns.services.connection import start_linkedin_connection_auth
        from apps.linkedin_campaigns.models import LinkedInConnectionAttemptStatus

        mock_client = mock_unipile_cls.return_value
        mock_client.hosted_auth_link.return_value = 'https://hosted.unipile.com/abc123'

        url, attempt = start_linkedin_connection_auth(self.workspace, self.user)

        self.assertEqual(url, 'https://hosted.unipile.com/abc123')
        self.assertEqual(attempt.status, LinkedInConnectionAttemptStatus.PENDING)
        self.assertEqual(
            LinkedInConnection.objects.filter(workspace=self.workspace).count(), 0,
            "No connection should exist until the user approves the mobile notification.",
        )

    @patch('apps.linkedin_campaigns.services.connection.Unipile')
    def test_callback_success_creates_connection_and_resolves_attempt(self, mock_unipile_cls):
        from apps.linkedin_campaigns.services.connection import (
            start_linkedin_connection_auth, resolve_connection_attempt_from_callback,
        )
        from apps.linkedin_campaigns.models import LinkedInConnectionAttemptStatus

        mock_client = mock_unipile_cls.return_value
        mock_client.hosted_auth_link.return_value = 'https://hosted.unipile.com/abc123'
        mock_client.get_account.return_value = {'name': 'Jane Doe', 'sources': [{'status': 'OK'}]}
        mock_client._request.return_value = {
            'first_name': 'Jane', 'last_name': 'Doe',
            'public_identifier': 'jane-doe', 'email': 'jane@example.com',
        }

        _, attempt = start_linkedin_connection_auth(self.workspace, self.user)
        self.assertEqual(
            LinkedInConnection.objects.filter(workspace=self.workspace).count(), 0,
            "Still no connection before the callback arrives.",
        )

        resolved = resolve_connection_attempt_from_callback({
            'name': attempt.correlation_name,
            'account_id': 'unipile_acc_123',
            'status': 'CREATION_SUCCESS',
        })

        self.assertEqual(resolved.status, LinkedInConnectionAttemptStatus.SUCCEEDED)
        connection = LinkedInConnection.objects.get(workspace=self.workspace)
        self.assertEqual(connection.unipile_account_id, 'unipile_acc_123')
        self.assertEqual(connection.status, LinkedInConnectionStatus.CONNECTED)
        self.assertEqual(resolved.resulting_connection_id, connection.id)

    @patch('apps.linkedin_campaigns.services.connection.Unipile')
    def test_callback_failure_does_not_create_connection(self, mock_unipile_cls):
        from apps.linkedin_campaigns.services.connection import (
            start_linkedin_connection_auth, resolve_connection_attempt_from_callback,
        )
        from apps.linkedin_campaigns.models import LinkedInConnectionAttemptStatus

        mock_client = mock_unipile_cls.return_value
        mock_client.hosted_auth_link.return_value = 'https://hosted.unipile.com/abc123'

        _, attempt = start_linkedin_connection_auth(self.workspace, self.user)

        resolved = resolve_connection_attempt_from_callback({
            'name': attempt.correlation_name,
            'status': 'CREDENTIALS_ERROR',
        })

        self.assertEqual(resolved.status, LinkedInConnectionAttemptStatus.FAILED)
        self.assertEqual(LinkedInConnection.objects.filter(workspace=self.workspace).count(), 0)

    @patch('apps.linkedin_campaigns.services.connection.Unipile')
    def test_expired_attempt_reports_expired_status(self, mock_unipile_cls):
        from datetime import timedelta
        from apps.linkedin_campaigns.services.connection import (
            start_linkedin_connection_auth, get_latest_connection_attempt,
        )
        from apps.linkedin_campaigns.models import LinkedInConnectionAttempt, LinkedInConnectionAttemptStatus

        mock_client = mock_unipile_cls.return_value
        mock_client.hosted_auth_link.return_value = 'https://hosted.unipile.com/abc123'

        _, attempt = start_linkedin_connection_auth(self.workspace, self.user)
        # Simulate the 5-minute approval window having passed.
        LinkedInConnectionAttempt.objects.filter(pk=attempt.pk).update(
            expires_at=timezone.now() - timedelta(minutes=1),
        )

        latest = get_latest_connection_attempt(self.workspace)
        self.assertEqual(latest.status, LinkedInConnectionAttemptStatus.EXPIRED)

    @patch('apps.linkedin_campaigns.services.connection.Unipile')
    def test_resend_expires_old_attempt_and_issues_a_new_one(self, mock_unipile_cls):
        from apps.linkedin_campaigns.services.connection import (
            start_linkedin_connection_auth, resend_linkedin_connection_auth,
        )
        from apps.linkedin_campaigns.models import LinkedInConnectionAttempt, LinkedInConnectionAttemptStatus

        mock_client = mock_unipile_cls.return_value
        mock_client.hosted_auth_link.return_value = 'https://hosted.unipile.com/first'

        _, first_attempt = start_linkedin_connection_auth(self.workspace, self.user)
        self.assertEqual(first_attempt.status, LinkedInConnectionAttemptStatus.PENDING)

        mock_client.hosted_auth_link.return_value = 'https://hosted.unipile.com/second'
        url, second_attempt = resend_linkedin_connection_auth(self.workspace, self.user)

        self.assertEqual(url, 'https://hosted.unipile.com/second')
        self.assertNotEqual(second_attempt.id, first_attempt.id)
        self.assertEqual(second_attempt.status, LinkedInConnectionAttemptStatus.PENDING)

        first_attempt.refresh_from_db()
        self.assertEqual(
            first_attempt.status, LinkedInConnectionAttemptStatus.EXPIRED,
            "Resend must retire the old pending attempt so a late callback for it can't resolve it.",
        )

    def test_webhook_listener_routes_hosted_auth_callback_separately_from_message_events(self):
        """A payload with no event/type but with `name` must go to the connection-
        attempt resolver, not the messaging webhook handler (which requires an
        existing LinkedInConnection and would just skip it as 'connection_not_found')."""
        from rest_framework.test import APIClient

        with patch(
            'apps.linkedin_campaigns.services.connection.resolve_connection_attempt_from_callback'
        ) as mock_resolve, patch(
            'apps.linkedin_campaigns.services.webhooks.handle_unipile_webhook_event'
        ) as mock_handle:
            mock_resolve.return_value = None
            client = APIClient()
            resp = client.post(
                '/api/v1/linkedin-campaigns/webhooks/unipile/',
                {'name': 'ws_abc_123', 'account_id': 'acc_1', 'status': 'CREATION_SUCCESS'},
                format='json',
            )
            self.assertEqual(resp.status_code, 200)
            mock_resolve.assert_called_once()
            mock_handle.assert_not_called()










class UnipileInMailPayloadTests(SimpleTestCase):
    """InMail must be requested via Unipile's bracket-notation multipart fields.

    Regression guard: the options={"linkedin": {...}} JSON blob previously used
    here is not a field Unipile recognises, so it was dropped silently and the
    call degraded to a plain classic message — which LinkedIn refuses for any
    non-1st-degree recipient with errors/no_connection_with_recipient.
    """

    def _capture_form(self, **start_chat_kwargs):
        from apps.linkedin_campaigns.services.unipile_client import Unipile

        client = Unipile(dsn='https://api.example.com', api_key='k')
        with patch.object(client, '_request', return_value={'chat_id': 'c1'}) as req:
            client.start_chat('acct_1', ['ACoAAA123'], 'Hello there', **start_chat_kwargs)
        self.assertEqual(req.call_args.args, ('POST', '/chats'))
        return dict(
            (name, value[1]) for name, value in req.call_args.kwargs['files']
        )

    def test_inmail_sends_linkedin_bracket_fields(self):
        fields = self._capture_form(inmail=True)

        self.assertEqual(fields.get('linkedin[api]'), 'classic')
        self.assertEqual(fields.get('linkedin[inmail]'), 'true')
        self.assertNotIn('options', fields, 'Unipile ignores an "options" field entirely.')

    def test_regular_message_does_not_request_inmail(self):
        fields = self._capture_form()

        self.assertNotIn('linkedin[inmail]', fields)
        self.assertNotIn('linkedin[api]', fields)
        self.assertEqual(fields.get('text'), 'Hello there')

    def test_sales_navigator_inmail_omits_classic_only_flag(self):
        """A Sales Navigator seat has no classic InMail credits, and the SN
        product exposes no `inmail` flag — its messages are InMails inherently."""
        fields = self._capture_form(inmail=True, linkedin_api='sales_navigator')

        self.assertEqual(fields.get('linkedin[api]'), 'sales_navigator')
        self.assertNotIn('linkedin[inmail]', fields)

    def test_premium_features_parsed_from_account_payload(self):
        from apps.linkedin_campaigns.services.unipile_client import Unipile

        client = Unipile(dsn='https://api.example.com', api_key='k')
        payload = {'connection_params': {'im': {'premiumFeatures': ['sales_navigator']}}}
        with patch.object(client, 'get_account', return_value=payload):
            self.assertEqual(client.get_premium_features('acct_1'), ['sales_navigator'])

        with patch.object(client, 'get_account', return_value={}):
            self.assertEqual(client.get_premium_features('acct_1'), [])


class LinkedInPendingInvitationTests(TestCase):
    """A lead who already has an invitation outstanding must not be re-invited.

    LinkedIn ignores the duplicate, but the enrollment used to stay parked on the
    invite step — so the pending/ignored branch (typically the InMail follow-up)
    never ran and the lead silently stalled.
    """

    def setUp(self):
        self.workspace = Workspace.objects.create(name='Pending Invite WS')
        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_pending_1',
            linkedin_username='pending_sender',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='pending@x.com', full_name='Pending Lead'),
            email='pending@x.com',
            first_name='Pending',
            linkedin_url='https://linkedin.com/in/pending-lead',
            consent_given=True,
        )
        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            name='Pending Invite Sequence',
            status=LinkedInSequenceStatus.ACTIVE,
        )
        # Connection Request ──accepted──> DM
        #                    ──ignored───> InMail
        self.step_invite = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=1,
            action_type='connection_request', message_text="Let's connect",
        )
        self.step_dm = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=2,
            action_type='message', message_text='Thanks for connecting',
        )
        self.step_inmail = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=3,
            action_type='inmail', message_text='Reaching out via InMail',
        )
        self.step_invite.next_step_yes = self.step_dm
        self.step_invite.next_step_no = self.step_inmail
        self.step_invite.save()

    def _run(self, profile):
        from apps.linkedin_campaigns.services.enrollment import enroll_lead_in_sequence

        enrollment = enroll_lead_in_sequence(self.sequence, self.lead)
        enrollment.current_step = self.step_invite
        enrollment.current_step_order = self.step_invite.step_order
        enrollment.save(update_fields=['current_step', 'current_step_order'])

        with patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as mock_cls:
            client = MagicMock()
            mock_cls.return_value = client
            client.get_profile.return_value = profile
            client.send_invitation.return_value = {'invitation_id': 'inv_1'}
            result = send_linkedin_sequence_step(enrollment)

        enrollment.refresh_from_db()
        return result, enrollment, client

    def test_pending_invitation_skips_resend_and_takes_ignored_branch(self):
        result, enrollment, client = self._run({
            'provider_id': 'prov_pending',
            'network_distance': 'THIRD_DEGREE',
            'invitation': {'type': 'SENT', 'status': 'PENDING'},
        })

        self.assertEqual(result['reason'], 'invitation_already_pending')
        client.send_invitation.assert_not_called()
        self.assertEqual(
            enrollment.current_step_id, self.step_inmail.id,
            'A pending invite should fall through to the ignored/InMail branch.',
        )

    def test_no_pending_invitation_still_sends_request(self):
        result, enrollment, client = self._run({
            'provider_id': 'prov_fresh',
            'network_distance': 'THIRD_DEGREE',
        })

        client.send_invitation.assert_called_once()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.CONNECTION_SENT)

    def test_helper_ignores_received_or_resolved_invitations(self):
        from apps.linkedin_campaigns.services.send_orchestrator import has_pending_sent_invitation

        self.assertTrue(has_pending_sent_invitation({'invitation': {'type': 'SENT', 'status': 'PENDING'}}))
        # An invitation *they* sent us is not ours to skip over.
        self.assertFalse(has_pending_sent_invitation({'invitation': {'type': 'RECEIVED', 'status': 'PENDING'}}))
        self.assertFalse(has_pending_sent_invitation({'invitation': {'type': 'SENT', 'status': 'ACCEPTED'}}))
        self.assertFalse(has_pending_sent_invitation({}))

    def test_already_invited_error_also_takes_ignored_branch(self):
        """LinkedIn's own 422 must route to InMail even when the profile payload
        carries no `invitation` field for the pre-check to catch."""
        from apps.linkedin_campaigns.services.unipile_client import UnipileError
        from apps.linkedin_campaigns.services.enrollment import enroll_lead_in_sequence

        enrollment = enroll_lead_in_sequence(self.sequence, self.lead)
        enrollment.current_step = self.step_invite
        enrollment.current_step_order = self.step_invite.step_order
        enrollment.save(update_fields=['current_step', 'current_step_order'])

        with patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as mock_cls:
            client = MagicMock()
            mock_cls.return_value = client
            # No `invitation` key at all — the pre-check cannot help here.
            client.get_profile.return_value = {
                'provider_id': 'prov_x', 'network_distance': 'THIRD_DEGREE',
            }
            client.send_invitation.side_effect = UnipileError(422, {
                'status': 422,
                'type': 'errors/already_invited_recently',
                'title': 'Should delay new invitation to this recipient',
                'detail': 'An invitation has already been sent recently to this recipient.',
            })
            result = send_linkedin_sequence_step(enrollment)

        enrollment.refresh_from_db()
        self.assertEqual(result['reason'], 'invitation_already_pending')
        self.assertEqual(
            enrollment.current_step_id, self.step_inmail.id,
            'already_invited_recently must advance to the InMail branch, not retry.',
        )

    def test_unrelated_invite_error_still_propagates(self):
        """Only the already-invited case is swallowed; real failures must surface."""
        from apps.linkedin_campaigns.services.unipile_client import UnipileError
        from apps.linkedin_campaigns.services.enrollment import enroll_lead_in_sequence

        enrollment = enroll_lead_in_sequence(self.sequence, self.lead)
        enrollment.current_step = self.step_invite
        enrollment.current_step_order = self.step_invite.step_order
        enrollment.save(update_fields=['current_step', 'current_step_order'])

        with patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as mock_cls:
            client = MagicMock()
            mock_cls.return_value = client
            client.get_profile.return_value = {
                'provider_id': 'prov_x', 'network_distance': 'THIRD_DEGREE',
            }
            client.send_invitation.side_effect = UnipileError(422, {
                'status': 422, 'type': 'errors/invalid_recipient', 'detail': 'Nope',
            })
            result = send_linkedin_sequence_step(enrollment)

        enrollment.refresh_from_db()
        self.assertEqual(result['status'], 'failed')
        self.assertEqual(
            enrollment.current_step_id, self.step_invite.id,
            'An unrelated failure must not skip the lead forward.',
        )


class TestWorkspaceLimitPersistence(TestCase):
    """The caps a workspace configures must outlive the accounts that carried them."""

    def setUp(self):
        from apps.workspaces.models import Workspace

        self.workspace = Workspace.objects.create(name="Limit Persistence WS")
        self.custom = {
            "message_daily_limit": 20,
            "connection_request_daily_limit": 10,
            "inmail_daily_limit": 5,
        }

    def test_defaults_apply_until_the_first_save(self):
        from apps.linkedin_campaigns.models import DEFAULT_DAILY_LIMITS, get_workspace_daily_limits

        self.assertEqual(get_workspace_daily_limits(self.workspace.id), DEFAULT_DAILY_LIMITS)

    def test_partial_save_keeps_the_other_limits(self):
        """Saving one field must not silently reset the caps left out of the payload."""
        from apps.linkedin_campaigns.models import (
            get_workspace_daily_limits,
            save_workspace_daily_limits,
        )

        save_workspace_daily_limits(self.workspace.id, self.custom)
        save_workspace_daily_limits(self.workspace.id, {"inmail_daily_limit": 7})

        limits = get_workspace_daily_limits(self.workspace.id)
        self.assertEqual(limits["inmail_daily_limit"], 7)
        self.assertEqual(limits["message_daily_limit"], 20)
        self.assertEqual(limits["connection_request_daily_limit"], 10)

    @patch('apps.linkedin_campaigns.services.connection.fetch_linkedin_profile')
    @patch('apps.linkedin_campaigns.services.connection.Unipile')
    def test_new_account_inherits_saved_limits(self, mock_unipile_cls, mock_fetch_profile):
        """A freshly connected account starts on the workspace's caps, not the defaults."""
        from apps.linkedin_campaigns.models import (
            LinkedInConnection,
            LinkedInConnectionStatus,
            save_workspace_daily_limits,
        )
        from apps.linkedin_campaigns.services.connection import (
            disconnect_linkedin_connection,
            sync_unipile_account_to_db,
        )

        mock_unipile_cls.return_value = MagicMock()
        mock_fetch_profile.return_value = {'first_name': 'New', 'last_name': 'Account'}

        old = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id="acc_old",
            status=LinkedInConnectionStatus.CONNECTED,
        )
        save_workspace_daily_limits(self.workspace.id, self.custom)
        LinkedInConnection.objects.filter(pk=old.pk).update(**self.custom)

        # The user deletes every account, then connects a different one
        disconnect_linkedin_connection(old)
        conn = sync_unipile_account_to_db(
            self.workspace,
            None,
            {"account_id": "acc_new", "name": "New Account", "sources": [{"status": "OK"}]},
        )

        self.assertEqual(conn.message_daily_limit, 20)
        self.assertEqual(conn.connection_request_daily_limit, 10)
        self.assertEqual(conn.inmail_daily_limit, 5)

    @patch('apps.linkedin_campaigns.services.connection.fetch_linkedin_profile')
    @patch('apps.linkedin_campaigns.services.connection.Unipile')
    def test_reconnecting_an_existing_account_keeps_its_own_limits(self, mock_unipile_cls, mock_fetch_profile):
        """Re-syncing a known account must not overwrite a per-account override."""
        from apps.linkedin_campaigns.models import (
            LinkedInConnection,
            LinkedInConnectionStatus,
            save_workspace_daily_limits,
        )
        from apps.linkedin_campaigns.services.connection import sync_unipile_account_to_db

        mock_unipile_cls.return_value = MagicMock()
        mock_fetch_profile.return_value = {'first_name': 'Same', 'last_name': 'Account'}

        save_workspace_daily_limits(self.workspace.id, self.custom)
        existing = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id="acc_same",
            status=LinkedInConnectionStatus.CONNECTED,
            message_daily_limit=99,
        )

        sync_unipile_account_to_db(
            self.workspace,
            None,
            {"account_id": "acc_same", "name": "Same Account", "sources": [{"status": "OK"}]},
        )

        existing.refresh_from_db()
        self.assertEqual(existing.message_daily_limit, 99)


class TestDailyLimitEnforcementFixes(TestCase):
    """Regressions for the per-action daily-cap plumbing.

    Each test here covers a defect that let sends escape the account's real caps or
    stranded a campaign after its first day.
    """

    def setUp(self):
        from apps.workspaces.models import Workspace
        from apps.linkedin_campaigns.models import LinkedInConnection, LinkedInConnectionStatus

        self.workspace = Workspace.objects.create(name="Daily Limit WS")
        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id="acc_limits",
            linkedin_username="limits_account",
            status=LinkedInConnectionStatus.CONNECTED,
            message_daily_limit=50,
            connection_request_daily_limit=30,
            inmail_daily_limit=20,
        )

    def test_midnight_reset_clears_every_per_action_counter(self):
        """The nightly task must zero all four counters, not just the generic one.

        Zeroing a subset while stamping daily_send_reset_at makes the lazy reset
        short-circuit, so the per-action counters stay at yesterday's value and every
        send is refused from day two onward.
        """
        from datetime import date, timedelta
        from apps.linkedin_campaigns.models import LinkedInConnection
        from apps.linkedin_campaigns.tasks import reset_linkedin_daily_send_counters
        from apps.linkedin_campaigns.services.sender_pool import (
            atomic_increment_connection_send_count,
        )

        yesterday = date.today() - timedelta(days=1)
        LinkedInConnection.objects.filter(pk=self.connection.pk).update(
            daily_send_reset_at=yesterday,
            daily_send_count=50,
            message_daily_send_count=50,
            connection_request_daily_send_count=30,
            inmail_daily_send_count=20,
        )

        reset_linkedin_daily_send_counters()

        conn = LinkedInConnection.objects.get(pk=self.connection.pk)
        self.assertEqual(conn.daily_send_reset_at, date.today())
        self.assertEqual(conn.message_daily_send_count, 0)
        self.assertEqual(conn.connection_request_daily_send_count, 0)
        self.assertEqual(conn.inmail_daily_send_count, 0)
        self.assertEqual(conn.daily_send_count, 0)

        # And capacity is genuinely usable again, not merely zeroed on paper.
        for action in ("direct_message", "connection_request", "inmail"):
            self.assertTrue(
                atomic_increment_connection_send_count(conn.id, action),
                "%s capacity must be available the day after a full day" % action,
            )

    def test_global_limits_payload_writes_per_action_fields(self):
        """The global card's three values must land on the caps the engine enforces."""
        from apps.linkedin_campaigns.api.views import parse_daily_limit_fields

        parsed = parse_daily_limit_fields({
            "message_daily_limit": 55,
            "connection_request_daily_limit": 25,
            "inmail_daily_limit": 15,
        })
        self.assertEqual(parsed, {
            "message_daily_limit": 55,
            "connection_request_daily_limit": 25,
            "inmail_daily_limit": 15,
        })

        with self.assertRaises(ValueError):
            parse_daily_limit_fields({"message_daily_limit": 0})
        with self.assertRaises(ValueError):
            parse_daily_limit_fields({"inmail_daily_limit": "abc"})
        # Absent fields are simply not written, so a partial payload is safe.
        self.assertEqual(parse_daily_limit_fields({"label": "x"}), {})

    def test_reserved_capacity_shrinks_the_days_allowance(self):
        """Capacity another sequence already booked comes off today's allowance."""
        from datetime import time, datetime, date
        import zoneinfo
        from apps.linkedin_campaigns.services.progressive_scheduler import (
            calculate_progressive_timestamps,
        )

        monday = date(2026, 8, 17)
        timestamps = calculate_progressive_timestamps(
            count=50,
            send_window_start=time(9, 0),
            send_window_end=time(17, 0),
            allowed_weekdays={0, 1, 2, 3, 4},
            timezone_name="UTC",
            daily_limit=50,
            base_datetime=datetime(2026, 8, 17, 8, 0, tzinfo=zoneinfo.ZoneInfo("UTC")),
            reserved_by_day={monday: 30},
        )

        self.assertEqual(len(timestamps), 50)
        day_one = [ts for ts in timestamps if ts.date() == monday]
        self.assertEqual(
            len(day_one), 20,
            "Only the 20 units left after the other sequence booked 30 belong to Monday.",
        )
        self.assertTrue(
            all(ts.date() > monday for ts in timestamps[20:]),
            "The remaining 30 must spill to later days.",
        )

    def test_fully_booked_day_is_skipped_entirely(self):
        """A day with zero remaining capacity yields no slots and does not hang."""
        from datetime import time, datetime, date
        import zoneinfo
        from apps.linkedin_campaigns.services.progressive_scheduler import (
            calculate_progressive_timestamps,
        )

        monday = date(2026, 8, 17)
        timestamps = calculate_progressive_timestamps(
            count=10,
            send_window_start=time(9, 0),
            send_window_end=time(17, 0),
            allowed_weekdays={0, 1, 2, 3, 4},
            timezone_name="UTC",
            daily_limit=50,
            base_datetime=datetime(2026, 8, 17, 8, 0, tzinfo=zoneinfo.ZoneInfo("UTC")),
            reserved_by_day={monday: 50},
        )

        self.assertEqual(len(timestamps), 10)
        self.assertTrue(all(ts.date() > monday for ts in timestamps))

    def test_hundred_leads_split_by_message_cap(self):
        """The headline case: 100 leads, 50 messages/day -> 50 today, 50 the next day."""
        from datetime import time, datetime, date
        import zoneinfo
        from apps.linkedin_campaigns.services.progressive_scheduler import (
            calculate_progressive_timestamps,
        )

        timestamps = calculate_progressive_timestamps(
            count=100,
            send_window_start=time(9, 0),
            send_window_end=time(17, 0),
            allowed_weekdays={0, 1, 2, 3, 4},
            timezone_name="UTC",
            daily_limit=50,
            base_datetime=datetime(2026, 8, 17, 8, 0, tzinfo=zoneinfo.ZoneInfo("UTC")),
        )

        self.assertEqual(len(timestamps), 100)
        self.assertEqual(len(set(timestamps)), 100, "Every lead gets its own slot.")
        self.assertEqual(len([t for t in timestamps if t.date() == date(2026, 8, 17)]), 50)
        self.assertEqual(len([t for t in timestamps if t.date() == date(2026, 8, 18)]), 50)
        for ts in timestamps:
            self.assertGreaterEqual(ts.time(), time(9, 0))
            self.assertLess(ts.time(), time(17, 0))


class LinkedInActionDelayRangeTests(SimpleTestCase):
    """The sequence's min/max delay sets the gap between actions on one account."""

    def _timestamps(self, count, delay_range, daily_limit=100, seed=7):
        import random
        import zoneinfo
        from datetime import datetime
        from apps.linkedin_campaigns.services.progressive_scheduler import calculate_progressive_timestamps

        return calculate_progressive_timestamps(
            count=count,
            send_window_start=time(9, 0),
            send_window_end=time(17, 0),
            allowed_weekdays={0, 1, 2, 3, 4},
            timezone_name="UTC",
            base_datetime=datetime(2026, 8, 17, 8, 0, tzinfo=zoneinfo.ZoneInfo("UTC")),  # Monday
            daily_limit=daily_limit,
            delay_range=delay_range,
            rng=random.Random(seed),
        )

    def test_gaps_fall_inside_the_configured_range(self):
        timestamps = self._timestamps(20, (10 * 60, 25 * 60))
        self.assertEqual(len(timestamps), 20)
        gaps = [(b - a).total_seconds() for a, b in zip(timestamps, timestamps[1:])]
        for gap in gaps:
            self.assertGreaterEqual(gap, 10 * 60)
            self.assertLessEqual(gap, 25 * 60)
        self.assertGreater(len(set(round(g) for g in gaps)), 1, "Gaps should vary, not be a fixed interval.")

    def test_actions_that_do_not_fit_the_window_move_to_the_next_day(self):
        # 60-minute gaps fit at most 8 actions (9:00 … 16:00) into a 9-17 window.
        timestamps = self._timestamps(12, (60 * 60, 60 * 60))
        monday = [ts for ts in timestamps if ts.date().isoformat() == "2026-08-17"]
        tuesday = [ts for ts in timestamps if ts.date().isoformat() == "2026-08-18"]
        self.assertEqual(len(monday), 8)
        self.assertEqual(len(tuesday), 4)
        for ts in timestamps:
            self.assertGreaterEqual(ts.time(), time(9, 0))
            self.assertLess(ts.time(), time(17, 0))

    def test_daily_limit_still_caps_each_day(self):
        timestamps = self._timestamps(10, (60, 120), daily_limit=4)
        by_day = {}
        for ts in timestamps:
            by_day[ts.date()] = by_day.get(ts.date(), 0) + 1
        self.assertTrue(all(n <= 4 for n in by_day.values()))
        self.assertEqual(sum(by_day.values()), 10)

    def test_sequence_delay_range(self):
        from types import SimpleNamespace
        from apps.linkedin_campaigns.services.progressive_scheduler import sequence_delay_range_seconds

        self.assertEqual(
            sequence_delay_range_seconds(SimpleNamespace(min_delay_minutes=10, max_delay_minutes=25)),
            (600.0, 1500.0),
        )
        # Swapped values are put in order rather than rejected at schedule time.
        self.assertEqual(
            sequence_delay_range_seconds(SimpleNamespace(min_delay_minutes=30, max_delay_minutes=5)),
            (300.0, 1800.0),
        )
        # No range set: keep the even spread.
        self.assertIsNone(
            sequence_delay_range_seconds(SimpleNamespace(min_delay_minutes=0, max_delay_minutes=0))
        )


class LinkedInSequenceDelayValidationTests(SimpleTestCase):
    def _errors(self, data, instance=None):
        from apps.linkedin_campaigns.api.serializers import LinkedInSequenceWriteSerializer

        serializer = LinkedInSequenceWriteSerializer(instance=instance, data=data, partial=True)
        serializer.is_valid()
        return serializer.errors

    def test_valid_range(self):
        self.assertEqual(self._errors({'min_delay_minutes': 5, 'max_delay_minutes': 15}), {})

    def test_min_above_max_is_rejected(self):
        self.assertIn('max_delay_minutes', self._errors({'min_delay_minutes': 20, 'max_delay_minutes': 10}))

    def test_zero_min_is_rejected(self):
        self.assertIn('min_delay_minutes', self._errors({'min_delay_minutes': 0, 'max_delay_minutes': 10}))

    def test_max_over_a_day_is_rejected(self):
        self.assertIn('max_delay_minutes', self._errors({'min_delay_minutes': 5, 'max_delay_minutes': 2000}))

    def test_partial_update_checks_against_stored_value(self):
        from types import SimpleNamespace

        stored = SimpleNamespace(min_delay_minutes=10, max_delay_minutes=25)
        self.assertIn('max_delay_minutes', self._errors({'max_delay_minutes': 5}, instance=stored))


class LinkedInDelayChangeRescheduleTests(TestCase):
    """Changing a live sequence's delay range re-plans its queued sends."""

    setUp = TestProgressiveTimeSplitScheduling.setUp

    def _enroll(self, n, status=LinkedInEnrollmentStatus.ACTIVE, **extra):
        from datetime import datetime
        import zoneinfo

        start = datetime(2026, 8, 18, 9, 0, tzinfo=zoneinfo.ZoneInfo("UTC"))
        out = []
        for i in range(n):
            lead = Lead.objects.create(
                workspace=self.workspace,
                person=Person.objects.create(primary_email=f"d{status}{i}@t.com", full_name=f"D {i}"),
                email=f"d{status}{i}@t.com",
                linkedin_url=f"https://linkedin.com/in/d-{status}-{i}",
                consent_given=True,
            )
            out.append(LinkedInSequenceEnrollment.objects.create(
                sequence=self.sequence, lead=lead, sender_connection=self.connection_a,
                status=status, current_step=self.step_dm,
                next_send_at=start + timezone.timedelta(minutes=2 * i), **extra,
            ))
        return out

    def _patch_delays(self, lo, hi):
        from rest_framework.test import APIClient
        from django.contrib.auth import get_user_model
        from apps.workspaces.models import WorkspaceMembership

        user = get_user_model().objects.create_user(
            email=f'delay-{lo}-{hi}@test.com', password='secretpassword123',
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=user, role='admin', is_active=True,
        )
        client = APIClient()
        client.force_authenticate(user=user)
        return client.patch(
            f'/api/v1/{self.workspace.id}/linkedin-sequences/{self.sequence.id}/',
            {'min_delay_minutes': lo, 'max_delay_minutes': hi},
            format='json',
        )

    def _gaps(self, enrollments):
        times = sorted(
            LinkedInSequenceEnrollment.objects.get(pk=e.pk).next_send_at for e in enrollments
        )
        return [(b - a).total_seconds() for a, b in zip(times, times[1:])]

    def test_live_sequence_queue_is_respaced(self):
        LinkedInSequence.objects.filter(pk=self.sequence.pk).update(status=LinkedInSequenceStatus.ACTIVE)
        self.sequence.refresh_from_db()
        queued = self._enroll(5)

        response = self._patch_delays(30, 40)

        self.assertEqual(response.status_code, 200, response.data)
        for gap in self._gaps(queued):
            self.assertGreaterEqual(gap, 30 * 60)
            self.assertLessEqual(gap, 40 * 60)

    def test_acceptance_rechecks_and_in_flight_sends_are_left_alone(self):
        LinkedInSequence.objects.filter(pk=self.sequence.pk).update(status=LinkedInSequenceStatus.ACTIVE)
        self.sequence.refresh_from_db()
        waiting = self._enroll(1, status=LinkedInEnrollmentStatus.CONNECTION_SENT)[0]
        sending = self._enroll(1, status=LinkedInEnrollmentStatus.RUNNING, is_processing=True)[0]
        before = {waiting.pk: waiting.next_send_at, sending.pk: sending.next_send_at}

        self._patch_delays(30, 40)

        for pk, when in before.items():
            self.assertEqual(LinkedInSequenceEnrollment.objects.get(pk=pk).next_send_at, when)

    def test_draft_sequence_is_not_rescheduled(self):
        queued = self._enroll(3)
        before = [e.next_send_at for e in queued]

        self._patch_delays(30, 40)

        after = [LinkedInSequenceEnrollment.objects.get(pk=e.pk).next_send_at for e in queued]
        self.assertEqual(before, after)

    def test_unchanged_range_does_not_reschedule(self):
        from unittest.mock import patch as mock_patch

        LinkedInSequence.objects.filter(pk=self.sequence.pk).update(status=LinkedInSequenceStatus.ACTIVE)
        self.sequence.refresh_from_db()
        with mock_patch(
            'apps.linkedin_campaigns.services.enrollment.reschedule_after_delay_change'
        ) as resched:
            self._patch_delays(self.sequence.min_delay_minutes, self.sequence.max_delay_minutes)
        resched.assert_not_called()
