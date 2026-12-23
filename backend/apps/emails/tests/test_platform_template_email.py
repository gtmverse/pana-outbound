"""Tests for workspace template → React Email bridge."""
from unittest.mock import patch

from django.test import SimpleTestCase

from apps.emails.services.platform_template_email import (
    build_platform_props,
    resolve_platform_template_id,
    send_workspace_template_email,
)


class PlatformTemplateEmailTests(SimpleTestCase):
    def test_resolve_explicit_platform_template_id(self):
        template = type('T', (), {'platform_template_id': 'lead_created', 'is_default': False})()
        self.assertEqual(resolve_platform_template_id(template, 'lead_created'), 'lead_created')

    def test_resolve_default_trigger_fallback(self):
        template = type('T', (), {'platform_template_id': '', 'is_default': True})()
        self.assertEqual(
            resolve_platform_template_id(template, 'lead_status_change'),
            'lead_status_change',
        )

    def test_resolve_custom_template_returns_none(self):
        template = type('T', (), {'platform_template_id': '', 'is_default': False})()
        self.assertIsNone(resolve_platform_template_id(template, 'lead_created'))

    def test_build_lead_created_props(self):
        props = build_platform_props(
            'lead_created',
            {
                'lead_name': 'Alex',
                'company_name': 'Acme',
                'lead_source': 'QR',
                'team_member_name': 'Jordan',
            },
        )
        self.assertEqual(props['lead_name'], 'Alex')
        self.assertEqual(props['sender_name'], 'Jordan')

    @patch('apps.emails.services.platform_template_email.send_platform_email')
    @patch('apps.emails.services.platform_template_email.EmailTemplateService.render_template')
    def test_send_uses_platform_when_configured(self, mock_render, mock_send):
        mock_render.return_value = {'subject': 'Hi Alex', 'body_html': '', 'body_text': ''}
        mock_send.return_value = {'id': 'msg_1'}

        template = type(
            'T',
            (),
            {
                'platform_template_id': 'lead_assigned',
                'is_default': True,
                'is_active': True,
                'subject': 'Assigned',
                'body_html': '<p>old</p>',
                'body_text': '',
            },
        )()

        result = send_workspace_template_email(
            template,
            'lead@example.com',
            {'lead_name': 'Alex', 'company_name': 'Acme', 'assigned_to': 'Jordan'},
            trigger_type='lead_assigned',
        )

        self.assertEqual(result['id'], 'msg_1')
        mock_send.assert_called_once()
        call = mock_send.call_args
        self.assertEqual(call.kwargs['subject'], 'Hi Alex')
        # send_platform_email(template_id, to, props, *, subject=...): props is positional.
        self.assertEqual(call.args[2]['assigned_to'], 'Jordan')
