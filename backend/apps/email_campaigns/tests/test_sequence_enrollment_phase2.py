"""Tests for sequence enrollment scoping and one-shot nurture dedup."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.email_campaigns.models import (
    EmailSequence,
    SequenceStatus,
    SequenceStep,
    SequenceTriggerType,
)
from apps.email_campaigns.services.enrollment import (
    enroll_leads_for_trigger,
    lead_has_nurture_sequence,
)
from apps.emails.models import EmailTemplate, EmailTrigger
from apps.emails.services.trigger_service import EmailTriggerService
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class SequenceEnrollmentPhase2Tests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='seq-p2@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Seq P2', slug='seq-p2')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name='Apollo nurture',
            status=SequenceStatus.ACTIVE,
            trigger_type=SequenceTriggerType.LEAD_CREATED,
            trigger_conditions={'source': 'apollo'},
            require_consent=False,
            created_by=self.user,
        )
        SequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            delay_days=0,
            delay_hours=0,
            subject='Hi',
            body_html='<p>Hi</p>',
            is_enabled=True,
        )
        self.person = Person.objects.create(
            primary_email='lead@example.com',
            full_name='Lead',
        )

    def _lead(self, **kwargs):
        defaults = dict(
            workspace=self.workspace,
            person=self.person,
            email='lead@example.com',
            first_name='Lead',
            source='apollo',
            captured_by=self.user,
            consent_given=True,
        )
        defaults.update(kwargs)
        return Lead.objects.create(**defaults)

    def test_source_scoped_sequence_enrolls_matching_lead(self):
        lead = self._lead()
        enrolled = enroll_leads_for_trigger(
            self.workspace.id,
            lead,
            SequenceTriggerType.LEAD_CREATED,
        )
        self.assertEqual(len(enrolled), 1)

    def test_source_scoped_sequence_skips_other_source(self):
        lead = self._lead(source='manual')
        enrolled = enroll_leads_for_trigger(
            self.workspace.id,
            lead,
            SequenceTriggerType.LEAD_CREATED,
        )
        self.assertEqual(len(enrolled), 0)

    def test_source_condition(self):
        self.sequence.trigger_conditions = {'sources': ['csv']}
        self.sequence.save(update_fields=['trigger_conditions'])
        lead = self._lead(source='manual')
        self.assertEqual(
            enroll_leads_for_trigger(
                self.workspace.id,
                lead,
                SequenceTriggerType.LEAD_CREATED,
            ),
            [],
        )
        form_lead = self._lead(
            person=Person.objects.create(
                primary_email='form@example.com',
                full_name='Form',
            ),
            email='form@example.com',
            source='csv',
        )
        self.assertEqual(
            len(
                enroll_leads_for_trigger(
                    self.workspace.id,
                    form_lead,
                    SequenceTriggerType.LEAD_CREATED,
                )
            ),
            1,
        )


class NurtureDedupTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='dedup@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Dedup WS', slug='dedup-ws')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name='Owns nurture',
            status=SequenceStatus.ACTIVE,
            trigger_type=SequenceTriggerType.LEAD_CREATED,
            trigger_conditions={},
            require_consent=False,
            created_by=self.user,
        )
        SequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            subject='Seq',
            body_html='<p>Seq</p>',
            is_enabled=True,
        )
        self.template = EmailTemplate.objects.create(
            workspace=self.workspace,
            name='One-shot',
            category='lead',
            subject='One shot',
            body_html='<p>One</p>',
            is_active=True,
        )
        EmailTrigger.objects.create(
            template=self.template,
            trigger_type='lead_created',
            is_enabled=True,
        )
        person = Person.objects.create(
            primary_email='dedup-lead@example.com',
            full_name='Dedup',
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email='dedup-lead@example.com',
            first_name='Dedup',
            source='manual',
            captured_by=self.user,
            consent_given=True,
        )

    def test_lead_has_nurture_sequence(self):
        self.assertTrue(
            lead_has_nurture_sequence(
                self.workspace.id,
                self.lead,
                SequenceTriggerType.LEAD_CREATED,
            )
        )

    @patch('apps.emails.services.trigger_service.send_customer_template_email')
    def test_one_shot_skipped_when_sequence_matches(self, mock_send):
        results = EmailTriggerService.trigger_lead_emails(
            'lead_created',
            self.lead,
            workspace=self.workspace,
        )
        self.assertEqual(results, [])
        mock_send.assert_not_called()

    @patch('apps.emails.services.trigger_service.send_customer_template_email')
    def test_one_shot_sends_when_no_sequence(self, mock_send):
        self.sequence.status = SequenceStatus.PAUSED
        self.sequence.save(update_fields=['status'])
        mock_send.return_value = {'id': 'msg-1'}
        results = EmailTriggerService.trigger_lead_emails(
            'lead_created',
            self.lead,
            workspace=self.workspace,
        )
        self.assertEqual(len(results), 1)
        mock_send.assert_called_once()
