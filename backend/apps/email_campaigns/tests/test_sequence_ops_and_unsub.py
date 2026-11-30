"""Tests for unsubscribe HMAC, sequence duplicate, and delete rules."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from apps.email_campaigns.models import (
    CampaignStatus,
    EmailCampaign,
    EmailSequence,
    EmailUnsubscribe,
    EnrollmentStatus,
    SequenceEnrollment,
    SequenceStatus,
    SequenceStep,
)
from apps.email_campaigns.services.enrollment import enroll_lead_in_sequence
from apps.email_campaigns.services.gmail_adapter import build_mime_message
from apps.email_campaigns.services.sequence_ops import duplicate_sequence
from apps.email_campaigns.services.unsubscribe import (
    build_unsubscribe_token,
    is_unsubscribed,
    list_unsubscribe_headers,
    record_unsubscribe,
    verify_unsubscribe_token,
)
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class UnsubscribeTokenTests(TestCase):
    def test_roundtrip_accepts_valid_token(self):
        token = build_unsubscribe_token('ws-1', 'Person@Example.COM')
        self.assertTrue(verify_unsubscribe_token('ws-1', 'person@example.com', token))

    def test_rejects_wrong_email_or_workspace(self):
        token = build_unsubscribe_token('ws-1', 'a@example.com')
        self.assertFalse(verify_unsubscribe_token('ws-1', 'b@example.com', token))
        self.assertFalse(verify_unsubscribe_token('ws-2', 'a@example.com', token))

    def test_rejects_tampered_signature(self):
        token = build_unsubscribe_token('ws-1', 'a@example.com')
        ts, _, _ = token.partition('.')
        self.assertFalse(verify_unsubscribe_token('ws-1', 'a@example.com', f'{ts}.deadbeef'))

    @override_settings(SECRET_KEY='test-secret-for-unsub')
    def test_unsubscribe_view_rejects_bad_token(self):
        workspace = Workspace.objects.create(name='Unsub', slug='unsub-hmac')
        client = APIClient()
        url = f'/api/v1/unsubscribe/{workspace.id}/not.a.valid.token/'
        resp = client.get(
            url,
            {'email': 'a@example.com'},
            HTTP_ACCEPT='application/json',
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(resp.json().get('unsubscribed'))

    @override_settings(SECRET_KEY='test-secret-for-unsub')
    def test_unsubscribe_view_accepts_valid_token(self):
        workspace = Workspace.objects.create(name='Unsub Ok', slug='unsub-ok')
        email = 'ok@example.com'
        token = build_unsubscribe_token(workspace.id, email)
        client = APIClient()
        url = f'/api/v1/unsubscribe/{workspace.id}/{token}/'
        resp = client.get(
            url,
            {'email': email},
            HTTP_ACCEPT='application/json',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertTrue(resp.json().get('unsubscribed'))

    @override_settings(SECRET_KEY='test-secret-for-unsub')
    def test_unsubscribe_view_html_for_browsers(self):
        workspace = Workspace.objects.create(name='Unsub Html', slug='unsub-html')
        email = 'html@example.com'
        token = build_unsubscribe_token(workspace.id, email)
        client = APIClient()
        url = f'/api/v1/unsubscribe/{workspace.id}/{token}/'
        resp = client.get(
            url,
            {'email': email},
            HTTP_ACCEPT='text/html',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIn(b'Unsubscribed', resp.content)
        self.assertTrue(
            EmailUnsubscribe.objects.filter(
                workspace=workspace,
                email=email,
            ).exists()
        )

    @override_settings(SECRET_KEY='test-secret-for-unsub')
    def test_one_click_post_unsubscribes(self):
        workspace = Workspace.objects.create(name='Unsub Post', slug='unsub-post')
        email = 'post@example.com'
        token = build_unsubscribe_token(workspace.id, email)
        client = APIClient()
        url = f'/api/v1/unsubscribe/{workspace.id}/{token}/'
        resp = client.post(
            f'{url}?email={email}',
            data='List-Unsubscribe=One-Click',
            content_type='application/x-www-form-urlencoded',
            HTTP_ACCEPT='text/html',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertTrue(is_unsubscribed(workspace.id, email))

    def test_list_unsubscribe_headers(self):
        headers = list_unsubscribe_headers('https://api.example.com/u')
        self.assertEqual(headers['List-Unsubscribe'], '<https://api.example.com/u>')
        self.assertEqual(
            headers['List-Unsubscribe-Post'],
            'List-Unsubscribe=One-Click',
        )
        raw, _ = build_mime_message(
            from_email='from@example.com',
            from_name='From',
            to_email='to@example.com',
            subject='Hi',
            html='<p>Hi</p>',
            extra_headers=headers,
        )
        import base64
        decoded = base64.urlsafe_b64decode(raw + '===').decode('utf-8', errors='replace')
        self.assertIn('List-Unsubscribe:', decoded)
        self.assertIn('List-Unsubscribe-Post:', decoded)


class SequenceDuplicateDeleteTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='seq-ops@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Seq Ops', slug='seq-ops')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name='Source',
            status=SequenceStatus.ACTIVE,
            trigger_type='audience',
            trigger_conditions={'audience_sync': True},
            sender_pool=[{'connection_id': 'x', 'weight': 1}],
            created_by=self.user,
        )
        SequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            delay_days=0,
            subject='Hello',
            body_html='<p>Hi</p>',
            is_enabled=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_duplicate_sequence_is_draft_with_steps(self):
        clone = duplicate_sequence(self.sequence, user=self.user)
        self.assertEqual(clone.status, SequenceStatus.DRAFT)
        self.assertEqual(clone.name, 'Source (copy)')
        self.assertEqual(clone.steps.count(), 1)
        self.assertEqual(clone.trigger_type, self.sequence.trigger_type)
        self.assertNotEqual(clone.id, self.sequence.id)

    def test_api_duplicate_returns_draft(self):
        url = (
            f'/api/v1/{self.workspace.id}/email-sequences/'
            f'{self.sequence.id}/duplicate/'
        )
        with patch(
            'apps.email_campaigns.api.views.workspace_has_email_campaigns_access',
            return_value=True,
        ):
            resp = self.client.post(url)
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data['status'], SequenceStatus.DRAFT)
        self.assertIn('(copy)', resp.data['name'])

    def test_cannot_delete_active_sequence(self):
        url = f'/api/v1/{self.workspace.id}/email-sequences/{self.sequence.id}/'
        with patch(
            'apps.email_campaigns.api.views.workspace_has_email_campaigns_access',
            return_value=True,
        ):
            resp = self.client.delete(url)
        self.assertEqual(resp.status_code, 400)
        self.assertTrue(EmailSequence.objects.filter(id=self.sequence.id).exists())

    def test_can_delete_paused_sequence(self):
        self.sequence.status = SequenceStatus.PAUSED
        self.sequence.save(update_fields=['status'])
        url = f'/api/v1/{self.workspace.id}/email-sequences/{self.sequence.id}/'
        with patch(
            'apps.email_campaigns.api.views.workspace_has_email_campaigns_access',
            return_value=True,
        ):
            resp = self.client.delete(url)
        self.assertEqual(resp.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(EmailSequence.objects.filter(id=self.sequence.id).exists())

    def test_cannot_archive_active_sequence(self):
        url = (
            f'/api/v1/{self.workspace.id}/email-sequences/'
            f'{self.sequence.id}/archive/'
        )
        with patch(
            'apps.email_campaigns.api.views.workspace_has_email_campaigns_access',
            return_value=True,
        ):
            resp = self.client.post(url)
        self.assertEqual(resp.status_code, 400)
        self.sequence.refresh_from_db()
        self.assertEqual(self.sequence.status, SequenceStatus.ACTIVE)

    def test_can_archive_paused_and_cannot_reactivate(self):
        self.sequence.status = SequenceStatus.PAUSED
        self.sequence.save(update_fields=['status'])
        archive_url = (
            f'/api/v1/{self.workspace.id}/email-sequences/'
            f'{self.sequence.id}/archive/'
        )
        activate_url = (
            f'/api/v1/{self.workspace.id}/email-sequences/'
            f'{self.sequence.id}/activate/'
        )
        with patch(
            'apps.email_campaigns.api.views.workspace_has_email_campaigns_access',
            return_value=True,
        ):
            archived = self.client.post(archive_url)
            self.assertEqual(archived.status_code, status.HTTP_200_OK)
            self.assertEqual(archived.data['status'], SequenceStatus.ARCHIVED)
            activate = self.client.post(activate_url)
        self.assertEqual(activate.status_code, 400)

    def _lead(self, email):
        person = Person.objects.create(primary_email=email, full_name=email)
        return Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email=email,
            first_name='A',
            source='manual',
            captured_by=self.user,
            consent_given=True,
        )

    def test_does_not_reenroll_after_reply(self):
        lead = self._lead('replied@example.com')
        enrollment = SequenceEnrollment.objects.filter(
            sequence=self.sequence,
            lead=lead,
        ).first()
        if enrollment is None:
            enrollment = SequenceEnrollment.objects.create(
                sequence=self.sequence,
                lead=lead,
                status=EnrollmentStatus.REPLIED,
                current_step_order=1,
            )
        else:
            enrollment.status = EnrollmentStatus.REPLIED
            enrollment.next_send_at = None
            enrollment.save(update_fields=['status', 'next_send_at'])
        result = enroll_lead_in_sequence(self.sequence, lead, force=True)
        self.assertIsNone(result)
        self.assertEqual(
            SequenceEnrollment.objects.filter(
                sequence=self.sequence,
                lead=lead,
            ).count(),
            1,
        )

    def test_email_change_carries_unsubscribe(self):
        lead = self._lead('old@example.com')
        record_unsubscribe(self.workspace.id, 'old@example.com')
        lead.email = 'new@example.com'
        lead.save(update_fields=['email'])
        self.assertTrue(is_unsubscribed(self.workspace.id, 'new@example.com'))
        self.assertTrue(is_unsubscribed(self.workspace.id, 'old@example.com'))


class LegacyBroadcastDeleteTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='bcast-del@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Bcast', slug='bcast-del')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_cannot_delete_while_sending(self):
        campaign = EmailCampaign.objects.create(
            workspace=self.workspace,
            name='Sending',
            status=CampaignStatus.SENDING,
            created_by=self.user,
        )
        url = f'/api/v1/{self.workspace.id}/email-campaigns/{campaign.id}/'
        with patch(
            'apps.email_campaigns.api.views.workspace_has_email_campaigns_access',
            return_value=True,
        ):
            resp = self.client.delete(url)
        self.assertEqual(resp.status_code, 400)
        self.assertTrue(EmailCampaign.objects.filter(id=campaign.id).exists())

    def test_can_delete_completed_campaign(self):
        campaign = EmailCampaign.objects.create(
            workspace=self.workspace,
            name='Done',
            status=CampaignStatus.COMPLETED,
            created_by=self.user,
        )
        url = f'/api/v1/{self.workspace.id}/email-campaigns/{campaign.id}/'
        with patch(
            'apps.email_campaigns.api.views.workspace_has_email_campaigns_access',
            return_value=True,
        ):
            resp = self.client.delete(url)
        self.assertEqual(resp.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(EmailCampaign.objects.filter(id=campaign.id).exists())
