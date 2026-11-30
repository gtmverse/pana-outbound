"""The WhatsApp panel has to say whose number it is sending from.

Every workspace sends from one platform-wide Meta number — META_WHATSAPP_* are
process settings, not per-workspace credentials. The panel showed the masked
number beside a green "Active" tick and nothing else, so an organiser reasonably
read it as their own WhatsApp Business number.

`is_shared_number` is reported by the API rather than assumed by the UI, so that
when per-workspace credentials land it flips on its own, per workspace.
"""

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.users.models.user import User
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

CONFIGURED = {
    'META_WHATSAPP_ACCESS_TOKEN': 'test-token',
    'META_WHATSAPP_PHONE_NUMBER_ID': '1234567890',
    'META_WHATSAPP_DISPLAY_NUMBER': '+919876543210',
}


class WhatsAppStatusTest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='wa-status@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Status WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner', is_active=True,
        )
        self.client.force_authenticate(user=self.user)

    def _get(self):
        return self.client.get(
            '/api/v1/integrations/whatsapp/status/',
            HTTP_X_WORKSPACE_ID=str(self.workspace.id),
        )

    @override_settings(**CONFIGURED)
    def test_a_configured_sender_is_reported_as_shared(self):
        resp = self._get()
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data['status'], 'active')
        self.assertTrue(resp.data['is_shared_number'])

    @override_settings(**CONFIGURED)
    def test_the_number_is_still_masked(self):
        # Saying it is shared must not mean showing it in full.
        resp = self._get()
        self.assertIn('XXXXX', resp.data['masked_number'])
        self.assertNotIn('543210', resp.data['masked_number'])

    @override_settings(
        META_WHATSAPP_ACCESS_TOKEN='',
        META_WHATSAPP_PHONE_NUMBER_ID='',
        META_WHATSAPP_DISPLAY_NUMBER='',
    )
    def test_nothing_configured_is_not_reported_as_shared(self):
        # No sender at all is not "a shared sender" — the panel would be
        # explaining a number that does not exist.
        resp = self._get()
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data['status'], 'not_configured')
        self.assertFalse(resp.data['is_shared_number'])
        self.assertIsNone(resp.data['masked_number'])

    @override_settings(**CONFIGURED)
    def test_the_master_toggle_being_off_does_not_hide_whose_number_it_is(self):
        self.workspace.is_whatsapp_enabled = False
        self.workspace.save(update_fields=['is_whatsapp_enabled'])

        resp = self._get()
        self.assertEqual(resp.data['status'], 'disabled')
        self.assertTrue(resp.data['is_shared_number'])

    @override_settings(**CONFIGURED)
    def test_a_non_member_cannot_read_the_status(self):
        outsider = User.objects.create_user(
            email='wa-outsider@example.com', password='password',
        )
        self.client.force_authenticate(user=outsider)

        self.assertEqual(self._get().status_code, 403)
