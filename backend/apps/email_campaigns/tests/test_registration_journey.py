"""Registration journey: exit invite sequences, enroll event_registration."""

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.email_campaigns.models import (
    EmailSequence,
    EnrollmentStatus,
    SequenceEnrollment,
    SequenceStatus,
    SequenceStep,
    SequenceTriggerType,
)
from apps.email_campaigns.services.enrollment import (
    enroll_lead_in_sequence,
    handle_lead_event_registered,
)
from apps.events.models.event import Event
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class RegistrationJourneyTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='reg-journey@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Reg Journey',
            slug='reg-journey',
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name='Summit',
            owner=self.user,
            start_date='2026-09-10',
            end_date='2026-09-11',
        )
        self.intent = EmailSequence.objects.create(
            workspace=self.workspace,
            name='Intent drip',
            status=SequenceStatus.ACTIVE,
            trigger_type=SequenceTriggerType.LEAD_CREATED,
            trigger_conditions={
                'event_id': str(self.event.id),
                'source': 'pre_event_signal',
            },
            require_consent=False,
            created_by=self.user,
        )
        SequenceStep.objects.create(
            sequence=self.intent,
            step_order=1,
            subject='Intent',
            body_html='<p>Intent</p>',
            is_enabled=True,
        )
        self.registered = EmailSequence.objects.create(
            workspace=self.workspace,
            name='Registered journey',
            status=SequenceStatus.ACTIVE,
            trigger_type=SequenceTriggerType.EVENT_REGISTRATION,
            trigger_conditions={'event_id': str(self.event.id)},
            require_consent=False,
            created_by=self.user,
        )
        SequenceStep.objects.create(
            sequence=self.registered,
            step_order=1,
            subject='Welcome registrant',
            body_html='<p>Welcome</p>',
            is_enabled=True,
        )

    def _lead(self, **kwargs):
        email = kwargs.pop('email', 'person@example.com')
        person = Person.objects.create(primary_email=email, full_name='P')
        defaults = dict(
            workspace=self.workspace,
            person=person,
            email=email,
            first_name='P',
            source='pre_event_signal',
            captured_by=self.user,
            consent_given=True,
            event=self.event,
        )
        defaults.update(kwargs)
        return Lead.objects.create(**defaults)

    def test_registration_stops_intent_and_enrolls_registered(self):
        lead = self._lead()
        # Simulate prior intent enrollment (signal convert path).
        enroll_lead_in_sequence(self.intent, lead, force=True)
        self.assertEqual(
            SequenceEnrollment.objects.filter(
                sequence=self.intent,
                lead=lead,
                status=EnrollmentStatus.ACTIVE,
            ).count(),
            1,
        )

        # Lead becomes a registrant (form recapture).
        lead.source = 'form'
        lead.save(update_fields=['source'])

        result = handle_lead_event_registered(lead)
        self.assertEqual(len(result['stopped']), 1)
        self.assertEqual(len(result['enrolled']), 1)

        intent_enroll = SequenceEnrollment.objects.get(
            sequence=self.intent,
            lead=lead,
        )
        self.assertEqual(intent_enroll.status, EnrollmentStatus.COMPLETED)
        self.assertIsNone(intent_enroll.next_send_at)

        self.assertTrue(
            SequenceEnrollment.objects.filter(
                sequence=self.registered,
                lead=lead,
                status=EnrollmentStatus.ACTIVE,
            ).exists()
        )

    def test_exit_on_registration_false_keeps_enrollment(self):
        self.intent.trigger_conditions = {
            'event_id': str(self.event.id),
            'exit_on_registration': False,
        }
        self.intent.save(update_fields=['trigger_conditions'])
        lead = self._lead()
        enroll_lead_in_sequence(self.intent, lead, force=True)
        lead.source = 'form'
        lead.save(update_fields=['source'])

        result = handle_lead_event_registered(lead)
        self.assertEqual(len(result['stopped']), 0)
        intent_enroll = SequenceEnrollment.objects.get(
            sequence=self.intent,
            lead=lead,
        )
        self.assertEqual(intent_enroll.status, EnrollmentStatus.ACTIVE)

    def test_new_form_registrant_enrolls_registration_not_lead_created(self):
        # Creating a form+event lead should enroll event_registration via signal,
        # not the intent (source-scoped) sequence.
        lead = self._lead(source='form', email='reg@example.com')
        self.assertFalse(
            SequenceEnrollment.objects.filter(
                sequence=self.intent,
                lead=lead,
            ).exists()
        )
        self.assertTrue(
            SequenceEnrollment.objects.filter(
                sequence=self.registered,
                lead=lead,
                status=EnrollmentStatus.ACTIVE,
            ).exists()
        )
