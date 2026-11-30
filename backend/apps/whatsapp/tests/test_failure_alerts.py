"""Somebody gets told when WhatsApp sending is broken.

Every failure mode here used to be silent. A paused template fails 100% of a
campaign's sends; an expired token does the same for every workspace. Both were
recorded in the message log and shown in an analytics tab nobody opens unless
they already suspect a problem — so in practice the organiser found out when an
attendee asked why no reminder arrived.
"""

from datetime import timedelta
from unittest.mock import patch

import requests
from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from apps.events.models.event import Event
from apps.notifications.models import Notification, NotificationEvent
from apps.users.models.user import User
from apps.whatsapp.models import WhatsAppMessageLog
from apps.whatsapp.models.campaign import WhatsAppCampaign
from apps.whatsapp.services.failure_alerts import (
    REASON_CONFIG,
    REASON_TEMPLATE,
    classify_failure,
)
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


class ClassifyFailureTest(TestCase):
    """Only "nothing is getting through" counts. Everything else is noise."""

    def test_template_errors(self):
        for code in (132001, 132015, 132016, 132000):
            self.assertEqual(classify_failure(code), REASON_TEMPLATE, code)

    def test_config_errors(self):
        for code in (190, 0, 131031, 133010):
            self.assertEqual(classify_failure(code), REASON_CONFIG, code)

    def test_a_missing_token_is_recognised_without_a_code(self):
        # Raised locally before the request, so Meta never gives it a code.
        self.assertEqual(
            classify_failure(None, 'WhatsApp Meta API configuration missing.'),
            REASON_CONFIG,
        )

    def test_per_recipient_failures_do_not_alert(self):
        # One bad number is normal in any campaign. Alerting on it would train
        # people to ignore the alerts.
        for code in (131026, 131047, 131050, 470, None):
            self.assertIsNone(classify_failure(code), code)

    def test_a_junk_code_does_not_crash(self):
        self.assertIsNone(classify_failure('not-a-number'))
        self.assertIsNone(classify_failure({}))


class FailureAlertTest(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(
            email='alert-admin@example.com', password='password',
        )
        self.member = User.objects.create_user(
            email='alert-member@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Alert WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='admin', is_active=True,
        )
        WorkspaceMembership.objects.create(
            user=self.member, workspace=self.workspace, role='member', is_active=True,
        )
        starts_at = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Alert Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Alert Campaign',
            trigger_type='form_submitted', status='active',
        )

    def tearDown(self):
        cache.clear()

    def _log(self, phone='919000000061', template='pre_event_reminder'):
        return WhatsAppMessageLog.objects.create(
            event=self.event, campaign=self.campaign,
            recipient_phone=phone, template_name=template, status='sent',
        )

    def _alert(self, log, **kwargs):
        from apps.whatsapp.services.failure_alerts import alert_on_send_failure

        return alert_on_send_failure(log, **kwargs)

    def test_a_template_error_raises_an_alert(self):
        self.assertTrue(self._alert(self._log(), meta_code=132015))

        event_row = NotificationEvent.objects.get(
            event_type='whatsapp.template_error',
        )
        self.assertEqual(event_row.payload['template_name'], 'pre_event_reminder')

    def test_a_config_error_raises_an_alert(self):
        self.assertTrue(self._alert(self._log(), meta_code=190))

        self.assertTrue(
            NotificationEvent.objects.filter(
                event_type='whatsapp.config_error',
            ).exists()
        )

    def test_a_routine_failure_raises_nothing(self):
        self.assertFalse(self._alert(self._log(), meta_code=131026))
        self.assertEqual(NotificationEvent.objects.count(), 0)

    def test_ten_thousand_failures_raise_one_alert(self):
        # The whole reason for the cooldown: a broken template fails every send
        # in the campaign, and the organiser needs telling once.
        raised = sum(
            1 for i in range(50)
            if self._alert(self._log(phone=f'9190000000{i:02d}'), meta_code=132015)
        )
        self.assertEqual(raised, 1)
        self.assertEqual(NotificationEvent.objects.count(), 1)

    def test_a_different_reason_still_gets_through(self):
        self._alert(self._log(), meta_code=132015)
        self.assertTrue(self._alert(self._log(phone='919000000062'), meta_code=190))

        self.assertEqual(NotificationEvent.objects.count(), 2)

    def test_an_alert_with_no_workspace_is_skipped_not_fatal(self):
        orphan = WhatsAppMessageLog.objects.create(
            recipient_phone='919000000063',
            template_name='pre_event_reminder', status='failed',
        )
        self.assertFalse(self._alert(orphan, meta_code=132015))

    def test_alerting_never_raises_into_the_send_path(self):
        # An alert that cannot be delivered must not take down the send that
        # noticed the problem.
        with patch(
            'apps.notifications.emitters.emit_notification_event',
            side_effect=RuntimeError('notifications are down'),
        ):
            self.assertFalse(self._alert(self._log(), meta_code=132015))


class AlertHandlerTest(TestCase):
    """The emitted event turns into a notification a person can read."""

    def setUp(self):
        cache.clear()
        self.admin = User.objects.create_user(
            email='handler-admin@example.com', password='password',
        )
        self.member = User.objects.create_user(
            email='handler-member@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Handler WS')
        WorkspaceMembership.objects.create(
            user=self.admin, workspace=self.workspace, role='admin', is_active=True,
        )
        WorkspaceMembership.objects.create(
            user=self.member, workspace=self.workspace, role='member', is_active=True,
        )
        starts_at = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.admin, name='Handler Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Broken Campaign',
            trigger_type='form_submitted', status='active',
        )

    def tearDown(self):
        cache.clear()

    def _run(self, event_type, payload):
        from apps.notifications.dispatcher import resolve_handler

        row = NotificationEvent.objects.create(
            workspace=self.workspace, event_type=event_type,
            payload=payload, status='pending',
        )
        handler = resolve_handler(event_type)
        self.assertIsNotNone(handler, event_type)
        handler(row)
        return row

    def test_template_error_notifies_admins_and_names_the_template(self):
        self._run('whatsapp.template_error', {
            'campaign_id': str(self.campaign.id),
            'event_id': str(self.event.id),
            'template_name': 'pre_event_reminder',
            'error_message': 'Template is paused',
        })

        note = Notification.objects.get(recipient=self.admin)
        self.assertIn('Broken Campaign', note.title)
        self.assertIn('pre_event_reminder', note.description)
        self.assertIn('Template is paused', note.description)

    def test_a_plain_member_is_not_alerted(self):
        # Only people who can act on it — otherwise it is noise for everyone.
        self._run('whatsapp.template_error', {
            'campaign_id': str(self.campaign.id),
            'template_name': 'pre_event_reminder',
        })

        self.assertFalse(
            Notification.objects.filter(recipient=self.member).exists()
        )

    def test_the_notification_links_to_the_campaign(self):
        self._run('whatsapp.template_error', {
            'campaign_id': str(self.campaign.id),
            'template_name': 'pre_event_reminder',
        })

        note = Notification.objects.get(recipient=self.admin)
        self.assertIn(str(self.campaign.id), note.target_url)

    def test_config_error_links_to_integration_settings(self):
        # The fix is in settings, not in the campaign.
        self._run('whatsapp.config_error', {
            'error_message': 'Access token expired',
        })

        note = Notification.objects.get(recipient=self.admin)
        self.assertIn('settings/integrations', note.target_url)
        self.assertIn('Access token expired', note.description)

    def test_running_the_handler_twice_does_not_notify_twice(self):
        payload = {
            'campaign_id': str(self.campaign.id),
            'template_name': 'pre_event_reminder',
        }
        self._run('whatsapp.template_error', payload)
        self._run('whatsapp.template_error', payload)

        self.assertEqual(
            Notification.objects.filter(recipient=self.admin).count(), 1,
        )


class SendPathAlertTest(TestCase):
    """The alert fires from the real send path, not just when called directly."""

    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(
            email='sendpath@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Send Path WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='admin', is_active=True,
        )
        starts_at = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='SP Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.log = WhatsAppMessageLog.objects.create(
            event=self.event, recipient_phone='919000000071',
            template_name='pre_event_reminder', status='queued',
        )

    def tearDown(self):
        cache.clear()

    def test_a_rejected_template_from_meta_alerts(self):
        from apps.whatsapp.services.meta_api import send_whatsapp_message

        response = requests.Response()
        response.status_code = 400
        response._content = (
            b'{"error": {"code": 132015, "message": "Template is paused"}}'
        )
        error = requests.exceptions.HTTPError(response=response)

        with patch('apps.whatsapp.services.meta_api.requests.post') as post:
            post.return_value.raise_for_status.side_effect = error
            post.return_value.status_code = 400
            with self.assertRaises(requests.exceptions.RequestException):
                send_whatsapp_message(
                    template_name='pre_event_reminder',
                    recipient_phone='919000000071',
                    event_id=self.event.id,
                    log_entry=self.log,
                )

        self.assertTrue(
            NotificationEvent.objects.filter(
                event_type='whatsapp.template_error',
            ).exists()
        )

    def test_missing_credentials_alert(self):
        from django.test import override_settings

        from apps.whatsapp.services.meta_api import send_whatsapp_message

        with override_settings(
            META_WHATSAPP_ACCESS_TOKEN='', META_WHATSAPP_PHONE_NUMBER_ID='',
        ):
            with self.assertRaises(ValueError):
                send_whatsapp_message(
                    template_name='pre_event_reminder',
                    recipient_phone='919000000071',
                    event_id=self.event.id,
                    log_entry=self.log,
                )

        self.assertTrue(
            NotificationEvent.objects.filter(
                event_type='whatsapp.config_error',
            ).exists()
        )
