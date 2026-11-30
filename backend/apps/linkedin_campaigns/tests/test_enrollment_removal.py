"""Removing leads from a LinkedIn campaign.

A lead added by mistake should disappear as if they were never enrolled, while a
lead who has already been messaged has to keep their trail — the send logs and step
executions hang off the enrollment row, so deleting it would quietly rewrite the
campaign's analytics for outreach that really happened.
"""

from django.test import TestCase
from django.utils import timezone

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.linkedin_campaigns.api.serializers import LinkedInSequenceSerializer
from apps.linkedin_campaigns.models import (
    DISPATCHABLE_ENROLLMENT_STATUSES,
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInEnrollmentStatus,
    LinkedInSendLog,
    LinkedInSendLogStatus,
    LinkedInSequence,
    LinkedInSequenceEnrollment,
    LinkedInSequenceStatus,
    LinkedInSequenceStep,
    LinkedInSequenceTriggerType,
)
from apps.linkedin_campaigns.services.enrollment import (
    manual_enroll_leads,
    remove_enrollments_from_sequence,
)
from apps.workspaces.models import Workspace


class RemoveLeadsFromCampaignTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Removal WS')
        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_removal',
            linkedin_username='removal_sender',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
        )
        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            name='Removal Sequence',
            status=LinkedInSequenceStatus.ACTIVE,
            # Manual entry, so creating a lead does not auto-enroll it through the
            # lead-created trigger and duplicate the rows these tests set up.
            trigger_type=LinkedInSequenceTriggerType.MANUAL_ENROLLMENT,
        )
        self.step = LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            action_type='connection_request',
            message_text='Hi there',
        )
        self.leads = [self._lead(i) for i in range(3)]

    def _lead(self, idx):
        email = f'removal_lead_{idx}@x.com'
        return Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email=email, full_name=f'Removal Lead {idx}'),
            email=email,
            first_name=f'Lead{idx}',
            linkedin_url=f'https://linkedin.com/in/removal-lead-{idx}',
            consent_given=True,
        )

    def _enroll(self, lead):
        return LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=lead,
            sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE,
            current_step=self.step,
            current_step_order=self.step.step_order,
            next_send_at=timezone.now(),
        )

    def _log_a_send(self, enrollment):
        return LinkedInSendLog.objects.create(
            workspace=self.workspace,
            lead=enrollment.lead,
            recipient_linkedin_url=enrollment.lead.linkedin_url,
            sequence_enrollment=enrollment,
            sequence_step=self.step,
            sender_connection=self.connection,
            status=LinkedInSendLogStatus.SENT,
            sent_at=timezone.now(),
        )

    def test_uncontacted_lead_is_deleted_outright(self):
        enrollment = self._enroll(self.leads[0])

        result = remove_enrollments_from_sequence(
            self.sequence, lead_ids=[str(self.leads[0].id)]
        )

        self.assertEqual(result['removed_count'], 1)
        self.assertEqual(result['deleted_count'], 1)
        self.assertFalse(
            LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).exists(),
            'A lead who was never contacted should leave no row behind.',
        )

    def test_contacted_lead_keeps_its_history(self):
        enrollment = self._enroll(self.leads[0])
        log = self._log_a_send(enrollment)

        result = remove_enrollments_from_sequence(
            self.sequence, lead_ids=[str(self.leads[0].id)]
        )

        self.assertEqual(result['stopped_count'], 1)
        self.assertEqual(result['deleted_count'], 0)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.REMOVED)
        self.assertIsNone(enrollment.next_send_at, 'A removed lead must have nothing queued.')
        self.assertTrue(
            LinkedInSendLog.objects.filter(pk=log.pk).exists(),
            'Removing a contacted lead must not cascade away what was already sent.',
        )
        self.assertNotIn(enrollment.status, DISPATCHABLE_ENROLLMENT_STATUSES)

    def test_removed_lead_drops_out_of_the_campaign_count(self):
        for lead in self.leads:
            self._enroll(lead)
        self._log_a_send(
            LinkedInSequenceEnrollment.objects.get(lead=self.leads[0])
        )

        remove_enrollments_from_sequence(self.sequence, lead_ids=[str(self.leads[0].id)])

        data = LinkedInSequenceSerializer(self.sequence).data
        self.assertEqual(
            data['enrollment_count'], 2,
            'The kept-for-history row must not still be counted as in the campaign.',
        )

    def test_remove_all_active_clears_the_campaign(self):
        for lead in self.leads:
            self._enroll(lead)

        result = remove_enrollments_from_sequence(self.sequence, remove_all_active=True)

        self.assertEqual(result['removed_count'], 3)
        self.assertEqual(
            LinkedInSequenceEnrollment.objects.filter(sequence=self.sequence)
            .exclude(status=LinkedInEnrollmentStatus.REMOVED)
            .count(),
            0,
        )

    def test_removing_nothing_is_a_no_op(self):
        self._enroll(self.leads[0])

        result = remove_enrollments_from_sequence(self.sequence)

        self.assertEqual(result['removed_count'], 0)
        self.assertEqual(LinkedInSequenceEnrollment.objects.count(), 1)

    def test_re_adding_a_removed_lead_revives_the_same_row(self):
        """Nothing constrains (sequence, lead) to be unique — a second row would put
        the lead in the campaign twice."""
        enrollment = self._enroll(self.leads[0])
        self._log_a_send(enrollment)
        remove_enrollments_from_sequence(self.sequence, lead_ids=[str(self.leads[0].id)])

        result = manual_enroll_leads(self.sequence, [str(self.leads[0].id)])

        self.assertEqual(result['enrolled'], [str(self.leads[0].id)])
        rows = LinkedInSequenceEnrollment.objects.filter(
            sequence=self.sequence, lead=self.leads[0]
        )
        self.assertEqual(rows.count(), 1, 'Re-adding must revive, not duplicate.')
        revived = rows.first()
        self.assertEqual(revived.pk, enrollment.pk)
        self.assertEqual(revived.status, LinkedInEnrollmentStatus.ACTIVE)
        self.assertIsNotNone(revived.next_send_at)
