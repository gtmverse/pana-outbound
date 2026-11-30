"""LinkedIn replies reaching the unified Campaign Replies inbox."""

from unittest.mock import MagicMock, patch

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.email_campaigns.services.campaign_replies import (
    list_campaign_reply_threads,
    sync_linkedin_replies,
)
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
    LinkedInSequenceActionType,
    LinkedInSequenceEnrollment,
    LinkedInSequenceStatus,
    LinkedInSequenceStep,
)
from apps.linkedin_campaigns.services.reply_detection import (
    process_linkedin_sequence_reply_checks,
)
from apps.linkedin_campaigns.services.webhooks import handle_unipile_webhook_event
from apps.workspaces.models import Workspace

OWN_ID = 'ACoAA_sender'
LEAD_ID = 'ACoAA_lead'

UNIPILE_SETTINGS = {'UNIPILE_DSN': 'api.example.com', 'UNIPILE_API_KEY': 'key'}


def unipile_message_received(account_id, *, chat_id, message_id, text, sender_id, profile_url=''):
    """Shape of Unipile's real message_received webhook (no is_sender flag)."""
    return {
        'event': 'message_received',
        'account_id': account_id,
        'account_type': 'LINKEDIN',
        'account_info': {'type': 'LINKEDIN', 'feature': 'classic', 'user_id': OWN_ID},
        'chat_id': chat_id,
        'message_id': message_id,
        'message': text,
        'timestamp': timezone.now().isoformat(),
        'sender': {
            'attendee_id': 'att_1',
            'attendee_name': 'Someone',
            'attendee_provider_id': sender_id,
            'attendee_profile_url': profile_url,
        },
    }


class LinkedInInboxRepliesTests(TestCase):
    def setUp(self):
        cache.clear()
        self.workspace = Workspace.objects.create(name='Inbox WS', slug='li-inbox')
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='ravi@ex.com', full_name='Ravi K'),
            email='ravi@ex.com',
            first_name='Ravi',
            linkedin_url='https://www.linkedin.com/in/ravi-k/',
            consent_given=True,
        )
        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_inbox',
            linkedin_username='sender_user',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
        )
        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name='Event invite',
            status=LinkedInSequenceStatus.ACTIVE,
            sender_connection=self.connection,
        )
        step = LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            action_type=LinkedInSequenceActionType.MESSAGE,
            message_text='Hi {first_name}',
        )
        sent_at = timezone.now() - timezone.timedelta(hours=1)
        self.enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=self.lead,
            sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE,
            current_step=step,
            current_step_order=1,
            last_sent_at=sent_at,
        )
        self.log = LinkedInSendLog.objects.create(
            workspace=self.workspace,
            lead=self.lead,
            recipient_linkedin_url=self.lead.linkedin_url,
            sequence_enrollment=self.enrollment,
            sequence_step=step,
            sender_connection=self.connection,
            unipile_chat_id='chat_1',
            status=LinkedInSendLogStatus.SENT,
            sent_at=sent_at,
        )

    def _inbox(self):
        return list_campaign_reply_threads(self.workspace.id, channel='linkedin')['results']

    def test_real_unipile_webhook_reply_lands_in_inbox(self):
        res = handle_unipile_webhook_event(unipile_message_received(
            'acc_inbox', chat_id='chat_1', message_id='m1',
            text='Count me in!', sender_id=LEAD_ID,
        ))
        self.assertEqual(res['status'], 'processed')

        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, LinkedInEnrollmentStatus.REPLIED)
        [thread] = self._inbox()
        self.assertEqual(thread['snippet'], 'Count me in!')
        self.assertTrue(thread['needs_attention'])

    def test_own_message_echo_is_ignored(self):
        res = handle_unipile_webhook_event(unipile_message_received(
            'acc_inbox', chat_id='chat_1', message_id='m_own',
            text='Hi Ravi', sender_id=OWN_ID,
        ))
        self.assertEqual(res['status'], 'ignored')
        self.assertEqual(self._inbox(), [])

    def test_repeat_webhook_records_message_once(self):
        payload = unipile_message_received(
            'acc_inbox', chat_id='chat_1', message_id='m_dup',
            text='Hello', sender_id=LEAD_ID,
        )
        handle_unipile_webhook_event(payload)
        handle_unipile_webhook_event({**payload, 'webhook_name': 'second'})
        self.assertEqual(
            LinkedInMessageHistory.objects.filter(unipile_message_id='m_dup').count(), 1,
        )

    def test_reply_on_unknown_chat_matches_lead_profile(self):
        """An invite note has no chat id yet; match the sender's profile instead."""
        self.log.unipile_chat_id = ''
        self.log.save(update_fields=['unipile_chat_id'])

        handle_unipile_webhook_event(unipile_message_received(
            'acc_inbox', chat_id='chat_new', message_id='m2', text='Thanks for connecting',
            sender_id=LEAD_ID, profile_url='https://www.linkedin.com/in/ravi-k',
        ))

        [thread] = self._inbox()
        self.assertEqual(thread['enrollment_id'], str(self.enrollment.id))
        self.log.refresh_from_db()
        self.assertEqual(self.log.unipile_chat_id, 'chat_new')

    @override_settings(**UNIPILE_SETTINGS)
    @patch('apps.linkedin_campaigns.services.reply_detection.Unipile')
    def test_poll_records_every_new_reply(self, mock_unipile_class):
        later = timezone.now()
        mock_unipile_class.return_value = MagicMock(list_messages=MagicMock(return_value=[
            {'is_sender': False, 'id': 'p2', 'text': 'Second', 'timestamp': later.isoformat()},
            {'is_sender': False, 'id': 'p1', 'text': 'First',
             'timestamp': (later - timezone.timedelta(minutes=1)).isoformat()},
        ]))

        process_linkedin_sequence_reply_checks(limit=10)

        texts = list(
            LinkedInMessageHistory.objects.filter(direction=LinkedInMessageDirection.INBOUND)
            .order_by('timestamp')
            .values_list('message_text', flat=True)
        )
        self.assertEqual(texts, ['First', 'Second'])
        self.assertEqual(self._inbox()[0]['snippet'], 'Second')

    @override_settings(**UNIPILE_SETTINGS)
    @patch('apps.linkedin_campaigns.services.reply_detection.Unipile')
    def test_poll_checks_finished_sequences(self, mock_unipile_class):
        self.enrollment.status = LinkedInEnrollmentStatus.COMPLETED
        self.enrollment.save(update_fields=['status'])
        mock_unipile_class.return_value = MagicMock(list_messages=MagicMock(return_value=[
            {'is_sender': False, 'id': 'c1', 'text': 'Late reply',
             'timestamp': timezone.now().isoformat()},
        ]))

        process_linkedin_sequence_reply_checks(limit=10)

        [thread] = self._inbox()
        self.assertEqual(thread['snippet'], 'Late reply')

    @override_settings(**UNIPILE_SETTINGS)
    @patch('apps.linkedin_campaigns.services.reply_detection.Unipile')
    def test_sync_is_throttled_per_workspace(self, mock_unipile_class):
        mock_unipile_class.return_value = MagicMock(list_messages=MagicMock(return_value=[]))

        first = sync_linkedin_replies(self.workspace.id)
        second = sync_linkedin_replies(self.workspace.id)

        self.assertEqual(first['status'], 'synced')
        self.assertEqual(first['checked'], 1)
        self.assertEqual(second['status'], 'throttled')
