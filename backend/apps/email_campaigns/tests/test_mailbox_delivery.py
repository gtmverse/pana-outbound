"""Tests for workspace-managed mailboxes, SMTP validation, and customer delivery."""

from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.email_campaigns.models import (
    EmailSendLog,
    MailboxAuthType,
    MailboxConnection,
    MailboxConnectionStatus,
    MailboxProvider,
    SendLogSource,
    SendLogStatus,
)
from apps.email_campaigns.services.mailbox_defaults import set_default_mailbox
from apps.email_campaigns.services.smtp_adapter import (
    SmtpValidationError,
    parse_smtp_payload,
    validate_smtp_host,
    validate_smtp_port,
)
from apps.emails.models import EmailTemplate
from apps.emails.services.customer_delivery import (
    send_customer_email,
    send_customer_template_email,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class SmtpValidationTests(TestCase):
    def test_rejects_loopback_host(self):
        with self.assertRaises(SmtpValidationError):
            validate_smtp_host('localhost')
        with self.assertRaises(SmtpValidationError):
            validate_smtp_host('127.0.0.1')

    def test_rejects_private_ip(self):
        with self.assertRaises(SmtpValidationError):
            validate_smtp_host('10.0.0.5')

    def test_rejects_disallowed_ports(self):
        with self.assertRaises(SmtpValidationError):
            validate_smtp_port(22)

    def test_parse_smtp_payload_strips_password_from_config(self):
        def _fake_host(h):
            return (h or '').strip().lower()

        with (
            patch(
                'apps.email_campaigns.services.smtp_adapter.validate_smtp_host',
                side_effect=_fake_host,
            ),
            patch(
                'apps.email_campaigns.services.imap_adapter.validate_smtp_host',
                side_effect=_fake_host,
            ),
        ):
            config, password, display_name, imap_password = parse_smtp_payload({
                'preset': 'zoho',
                'from_email': 'sales@example.com',
                'password': 'secret-app-pass',
                'display_name': 'Sales',
            })
        self.assertEqual(password, 'secret-app-pass')
        self.assertEqual(display_name, 'Sales')
        self.assertEqual(imap_password, '')
        self.assertEqual(config['host'], 'smtp.zoho.com')
        self.assertNotIn('password', config)
        self.assertFalse(config.get('imap_enabled'))

    def test_parse_smtp_payload_with_imap(self):
        def _fake_host(h):
            return (h or '').strip().lower()

        with (
            patch(
                'apps.email_campaigns.services.smtp_adapter.validate_smtp_host',
                side_effect=_fake_host,
            ),
            patch(
                'apps.email_campaigns.services.imap_adapter.validate_smtp_host',
                side_effect=_fake_host,
            ),
        ):
            config, password, display_name, imap_password = parse_smtp_payload({
                'preset': 'zoho',
                'from_email': 'sales@example.com',
                'password': 'secret-app-pass',
                'imap_enabled': True,
                'imap_password': 'imap-secret',
            })
        self.assertTrue(config['imap_enabled'])
        self.assertEqual(config['imap_host'], 'imap.zoho.com')
        self.assertEqual(config['imap_port'], 993)
        self.assertEqual(imap_password, 'imap-secret')
        self.assertNotIn('imap_password', config)


class MailboxModelTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='mailbox-admin@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Mailbox WS', slug='mailbox-ws')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )

    def test_single_default_constraint(self):
        MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.GMAIL,
            auth_type=MailboxAuthType.OAUTH2,
            email_address='a@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            is_default=True,
        )
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                MailboxConnection.objects.create(
                    workspace=self.workspace,
                    connected_by=self.user,
                    provider=MailboxProvider.OUTLOOK,
                    auth_type=MailboxAuthType.OAUTH2,
                    email_address='b@example.com',
                    status=MailboxConnectionStatus.CONNECTED,
                    is_default=True,
                )

    def test_duplicate_active_email_rejected(self):
        MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.GMAIL,
            email_address='same@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            is_default=True,
        )
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                MailboxConnection.objects.create(
                    workspace=self.workspace,
                    connected_by=self.user,
                    provider=MailboxProvider.OUTLOOK,
                    email_address='same@example.com',
                    status=MailboxConnectionStatus.CONNECTED,
                    is_default=False,
                )

    def test_set_default_clears_previous(self):
        first = MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.GMAIL,
            email_address='first@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            is_default=True,
        )
        second = MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.OUTLOOK,
            email_address='second@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            is_default=False,
        )
        set_default_mailbox(second)
        first.refresh_from_db()
        second.refresh_from_db()
        self.assertFalse(first.is_default)
        self.assertTrue(second.is_default)


class MailboxApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user(
            email='admin-mailbox@test.com',
            password='secret123',
        )
        self.member = User.objects.create_user(
            email='member-mailbox@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='API Mailbox WS', slug='api-mailbox-ws')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.admin,
            role='admin',
            is_active=True,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.member,
            role='viewer',
            is_active=True,
        )
        self.base = f'/api/v1/{self.workspace.id}/mailbox-connections/'

    def test_member_can_list_but_not_connect_mailboxes(self):
        self.client.force_authenticate(user=self.member)
        self.assertEqual(self.client.get(self.base).status_code, status.HTTP_200_OK)
        resp = self.client.post(f"{self.base}smtp/", {}, format="json")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_lists_workspace_mailboxes(self):
        MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.admin,
            provider=MailboxProvider.GMAIL,
            email_address='team@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            is_default=True,
        )
        self.client.force_authenticate(user=self.admin)
        resp = self.client.get(self.base)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp.data), 1)
        self.assertEqual(resp.data[0]['email_address'], 'team@example.com')
        self.assertTrue(resp.data[0]['is_default'])
        self.assertNotIn('credentials', resp.data[0])

    @patch('apps.email_campaigns.services.smtp_adapter.test_smtp_connection')
    @patch('apps.email_campaigns.services.smtp_adapter.settings_from_connection')
    @patch(
        'apps.email_campaigns.services.smtp_adapter.validate_smtp_host',
        return_value='smtp.zoho.com',
    )
    def test_admin_can_create_smtp_mailbox(self, _host, mock_settings, mock_test):
        mock_settings.return_value = MagicMock()
        mock_test.return_value = None
        self.client.force_authenticate(user=self.admin)
        resp = self.client.post(
            f'{self.base}smtp/',
            {
                'preset': 'zoho',
                'from_email': 'sales@company.com',
                'password': 'app-pass-123',
                'display_name': 'Sales',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data['provider'], 'smtp')
        self.assertTrue(resp.data['is_default'])
        self.assertNotIn('password', resp.data.get('config', {}))
        conn = MailboxConnection.objects.get(id=resp.data['id'])
        self.assertEqual(conn.credentials.get('password'), 'app-pass-123')


class CustomerDeliveryTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='delivery@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Delivery WS', slug='delivery-ws')
        self.template = EmailTemplate.objects.create(
            workspace=self.workspace,
            name='Lead hello',
            category='lead',
            subject='Hi {lead_name}',
            body_html='<p>Hello {lead_name}</p>',
            body_text='Hello {lead_name}',
            is_active=True,
        )

    def test_no_mailbox_does_not_use_resend(self):
        with patch('common.platform_email.send_platform_email') as resend:
            result = send_customer_email(
                self.workspace,
                to_email='lead@example.com',
                subject='Hi',
                html='<p>Hi</p>',
                source=SendLogSource.LEAD_TRIGGER,
            )
        self.assertIsNone(result.get('id'))
        self.assertIn('mailbox', (result.get('error') or '').lower())
        resend.assert_not_called()
        log = EmailSendLog.objects.get(workspace=self.workspace)
        self.assertEqual(log.status, SendLogStatus.FAILED)
        self.assertEqual(log.source, SendLogSource.LEAD_TRIGGER)

    @patch('apps.emails.services.customer_delivery.send_via_mailbox')
    def test_sends_via_default_mailbox(self, mock_send):
        mock_send.return_value = MagicMock(
            success=True,
            provider_message_id='msg-1',
            error='',
        )
        MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.GMAIL,
            email_address='sender@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            is_default=True,
            credentials={'access_token': 't', 'refresh_token': 'r'},
        )
        with patch('common.platform_email.send_platform_email') as resend:
            result = send_customer_template_email(
                self.workspace,
                self.template,
                'lead@example.com',
                {'lead_name': 'Ada'},
                trigger_type='lead_created',
                source=SendLogSource.LEAD_TRIGGER,
            )
        self.assertEqual(result.get('id'), 'msg-1')
        resend.assert_not_called()
        mock_send.assert_called_once()
        kwargs = mock_send.call_args.kwargs
        self.assertEqual(kwargs['to'], 'lead@example.com')
        self.assertIn('Ada', kwargs['html'])
        log = EmailSendLog.objects.get(workspace=self.workspace)
        self.assertEqual(log.status, SendLogStatus.SENT)

    @patch('apps.emails.services.customer_delivery.send_via_mailbox')
    def test_successful_send_logs_lead_activity(self, mock_send):
        from apps.leads.models import Lead, Person
        from apps.leads.models.activity import LeadActivity
        from apps.leads.services.lead_email_activity import LEAD_TRIGGER_EMAIL_ACTION

        mock_send.return_value = MagicMock(
            success=True,
            provider_message_id='msg-activity',
            error='',
        )
        MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.GMAIL,
            email_address='sender@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            is_default=True,
            credentials={'access_token': 't', 'refresh_token': 'r'},
        )
        person = Person.objects.create(primary_email='ada@example.com', full_name='Ada')
        lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email='ada@example.com',
            first_name='Ada',
            source='manual',
            captured_by=self.user,
        )
        result = send_customer_email(
            self.workspace,
            to_email='ada@example.com',
            subject='Welcome Ada',
            html='<p>Hello</p>',
            source=SendLogSource.LEAD_TRIGGER,
            lead=lead,
        )
        self.assertEqual(result.get('id'), 'msg-activity')
        activity = LeadActivity.objects.get(lead=lead)
        self.assertEqual(activity.action, LEAD_TRIGGER_EMAIL_ACTION)
        self.assertIn('Welcome Ada', activity.details)
