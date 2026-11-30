"""Tests for audience / list sequence enrollment."""

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.email_campaigns.models import (
    EmailSequence,
    SequenceEnrollment,
    SequenceStatus,
    SequenceStep,
    SequenceTriggerType,
)
from apps.email_campaigns.services.enrollment import enroll_audience_for_sequence
from apps.events.models.event import Event
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class AudienceEnrollmentTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='aud-seq@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Aud Seq', slug='aud-seq')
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
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name='List send',
            status=SequenceStatus.DRAFT,
            trigger_type=SequenceTriggerType.AUDIENCE,
            trigger_conditions={'event_id': str(self.event.id)},
            require_consent=True,
            created_by=self.user,
        )
        SequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            delay_days=0,
            delay_hours=0,
            subject='Hello',
            body_html='<p>Hello</p>',
            is_enabled=True,
        )

    def _lead(self, email, *, event=None, consent=True, source='manual'):
        person = Person.objects.create(primary_email=email, full_name=email)
        return Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email=email,
            first_name='A',
            source=source,
            captured_by=self.user,
            consent_given=consent,
            event=event or self.event,
        )

    def test_enrolls_matching_consenting_leads(self):
        match = self._lead('match@example.com', consent=True)
        self._lead('no-consent@example.com', consent=False)
        other_event = Event.objects.create(
            workspace=self.workspace,
            name='Other',
            owner=self.user,
            start_date='2026-10-01',
            end_date='2026-10-02',
        )
        self._lead('other@example.com', event=other_event, consent=True)

        result = enroll_audience_for_sequence(self.sequence, user=self.user)
        self.assertEqual(result['enrolled_count'], 1)
        self.assertEqual(result['enrolled'], [str(match.id)])
        self.assertTrue(
            SequenceEnrollment.objects.filter(
                sequence=self.sequence,
                lead=match,
            ).exists()
        )

    def test_idempotent_skip_already_enrolled(self):
        lead = self._lead('once@example.com')
        first = enroll_audience_for_sequence(self.sequence, user=self.user)
        second = enroll_audience_for_sequence(self.sequence, user=self.user)
        self.assertEqual(first['enrolled_count'], 1)
        self.assertEqual(second['enrolled_count'], 0)
        self.assertEqual(second['skipped_count'], 1)
        self.assertEqual(
            SequenceEnrollment.objects.filter(sequence=self.sequence).count(),
            1,
        )
        self.assertIn(str(lead.id), second['skipped'])

    def test_sync_picks_up_new_matching_leads(self):
        from apps.email_campaigns.services.enrollment import (
            maybe_enroll_lead_in_synced_audiences,
            sync_active_audience_sequences,
        )

        self.sequence.trigger_conditions = {
            'event_id': str(self.event.id),
            'audience_sync': True,
        }
        self.sequence.save(update_fields=['trigger_conditions', 'updated_at'])
        first = self._lead('early@example.com')
        enroll_audience_for_sequence(self.sequence, user=self.user)
        self.assertEqual(
            SequenceEnrollment.objects.filter(sequence=self.sequence).count(),
            1,
        )

        # New lead while still draft — not auto-added until Active + sync.
        late = self._lead('late@example.com')
        self.assertFalse(
            SequenceEnrollment.objects.filter(
                sequence=self.sequence,
                lead=late,
            ).exists()
        )

        self.sequence.status = SequenceStatus.ACTIVE
        self.sequence.save(update_fields=['status', 'updated_at'])
        enrolled = maybe_enroll_lead_in_synced_audiences(late)
        self.assertEqual(len(enrolled), 1)
        self.assertTrue(
            SequenceEnrollment.objects.filter(
                sequence=self.sequence,
                lead=late,
            ).exists()
        )
        self.assertEqual(maybe_enroll_lead_in_synced_audiences(first), [])

        # Periodic sync is idempotent.
        result = sync_active_audience_sequences()
        self.assertGreaterEqual(result['checked'], 1)
        self.assertEqual(result['enrolled'], 0)

    def test_enroll_without_steps_then_schedule_on_rebalance(self):
        from apps.email_campaigns.services.enrollment import (
            enroll_lead_in_sequence,
            rebalance_sequence_send_schedule,
        )

        # Remove step so audience can still be staged.
        self.sequence.steps.all().delete()
        lead = self._lead('nostep@example.com')
        enrollment = enroll_lead_in_sequence(self.sequence, lead, force=True)
        self.assertIsNotNone(enrollment)
        self.assertIsNone(enrollment.next_send_at)

        SequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            delay_days=0,
            delay_hours=0,
            subject='Hello',
            body_html='<p>Hello</p>',
            is_enabled=True,
        )
        updated = rebalance_sequence_send_schedule(self.sequence)
        self.assertEqual(updated, 1)
        enrollment.refresh_from_db()
        self.assertIsNotNone(enrollment.next_send_at)

    def test_sync_disabled_skips_new_leads(self):
        from apps.email_campaigns.services.enrollment import (
            maybe_enroll_lead_in_synced_audiences,
        )

        self.sequence.status = SequenceStatus.ACTIVE
        self.sequence.trigger_conditions = {
            'event_id': str(self.event.id),
            'audience_sync': False,
        }
        self.sequence.save(
            update_fields=['status', 'trigger_conditions', 'updated_at']
        )
        late = self._lead('nosync@example.com')
        self.assertEqual(maybe_enroll_lead_in_synced_audiences(late), [])

    def test_audience_sync_defaults_off_when_missing(self):
        from apps.email_campaigns.services.enrollment import (
            audience_sync_enabled,
            maybe_enroll_lead_in_synced_audiences,
        )

        self.sequence.status = SequenceStatus.ACTIVE
        self.sequence.trigger_conditions = {'event_id': str(self.event.id)}
        self.sequence.save(
            update_fields=['status', 'trigger_conditions', 'updated_at']
        )
        self.assertFalse(audience_sync_enabled(self.sequence))
        late = self._lead('default-off@example.com')
        self.assertEqual(maybe_enroll_lead_in_synced_audiences(late), [])

    def test_remove_enrollments_stops_and_excludes_from_list(self):
        from apps.email_campaigns.models import EnrollmentStatus
        from apps.email_campaigns.services.enrollment import (
            remove_enrollments_from_sequence,
        )
        from rest_framework.test import APIClient

        keep = self._lead('keep@example.com')
        drop = self._lead('drop@example.com')
        enroll_audience_for_sequence(self.sequence, user=self.user)
        drop_enroll = SequenceEnrollment.objects.get(
            sequence=self.sequence, lead=drop
        )
        result = remove_enrollments_from_sequence(
            self.sequence,
            enrollment_ids=[drop_enroll.id],
        )
        self.assertEqual(result['removed_count'], 1)
        drop_enroll.refresh_from_db()
        self.assertEqual(drop_enroll.status, EnrollmentStatus.REMOVED)
        self.assertIsNone(drop_enroll.next_send_at)
        self.assertTrue(
            SequenceEnrollment.objects.filter(
                sequence=self.sequence,
                lead=keep,
                status=EnrollmentStatus.ACTIVE,
            ).exists()
        )

        client = APIClient()
        client.force_authenticate(user=self.user)
        resp = client.get(
            f'/api/v1/{self.workspace.id}/email-sequences/'
            f'{self.sequence.id}/enrollments/'
        )
        self.assertEqual(resp.status_code, 200)
        emails = {row['lead_email'] for row in resp.data['results']}
        self.assertIn('keep@example.com', emails)
        self.assertNotIn('drop@example.com', emails)
