"""Keep-in-sync audience campaigns: new matching leads join an ACTIVE campaign."""

from django.test import TestCase

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.workspaces.models import Workspace
from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInSequence,
    LinkedInSequenceEnrollment,
    LinkedInSequenceStatus,
    LinkedInSequenceStep,
    LinkedInSequenceTriggerType,
)
from apps.linkedin_campaigns.services.enrollment import (
    audience_sync_enabled,
    maybe_enroll_lead_in_synced_audiences,
    sync_active_audience_sequences,
)


class LinkedInAudienceSyncTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Audience Sync WS')
        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_sync',
            linkedin_username='sync_sender',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
        )
        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            name='Synced Audience',
            status=LinkedInSequenceStatus.ACTIVE,
            trigger_type=LinkedInSequenceTriggerType.AUDIENCE,
            trigger_conditions={'status': 'qualified', 'audience_sync': True},
        )
        LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            action_type='message',
            message_text='Hello',
        )

    def make_lead(self, slug, *, status='qualified', linkedin=True):
        return Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(
                primary_email=f'{slug}@x.com', full_name=slug
            ),
            email=f'{slug}@x.com',
            first_name=slug,
            status=status,
            linkedin_url=f'https://linkedin.com/in/{slug}' if linkedin else '',
        )

    def enrolled(self, lead):
        return LinkedInSequenceEnrollment.objects.filter(
            sequence=self.sequence, lead=lead
        ).exists()

    def test_sync_enabled_flag(self):
        self.assertTrue(audience_sync_enabled(self.sequence))
        self.sequence.trigger_conditions = {'audience_sync': False}
        self.assertFalse(audience_sync_enabled(self.sequence))
        self.sequence.trigger_conditions = {}
        self.assertTrue(audience_sync_enabled(self.sequence))
        self.sequence.trigger_type = LinkedInSequenceTriggerType.LEAD_CREATED
        self.assertFalse(audience_sync_enabled(self.sequence))

    def test_new_matching_lead_is_enrolled_on_create(self):
        lead = self.make_lead('late')
        self.assertTrue(self.enrolled(lead))
        enrollment = LinkedInSequenceEnrollment.objects.get(
            sequence=self.sequence, lead=lead
        )
        self.assertIsNotNone(enrollment.next_send_at)
        self.assertEqual(enrollment.sender_connection_id, self.connection.id)

    def test_non_matching_lead_is_not_enrolled(self):
        lead = self.make_lead('other', status='disqualified')
        self.assertFalse(self.enrolled(lead))

    def test_lead_without_linkedin_url_is_not_enrolled(self):
        lead = self.make_lead('nourl', linkedin=False)
        self.assertFalse(self.enrolled(lead))

    def test_sync_off_skips_new_leads(self):
        self.sequence.trigger_conditions = {
            'status': 'qualified',
            'audience_sync': False,
        }
        self.sequence.save(update_fields=['trigger_conditions'])
        lead = self.make_lead('nosync')
        self.assertFalse(self.enrolled(lead))
        self.assertEqual(sync_active_audience_sequences()['enrolled'], 0)
        self.assertFalse(self.enrolled(lead))

    def test_inactive_campaign_skips_new_leads_until_active(self):
        self.sequence.status = LinkedInSequenceStatus.DRAFT
        self.sequence.save(update_fields=['status'])
        lead = self.make_lead('draft')
        self.assertFalse(self.enrolled(lead))

        self.sequence.status = LinkedInSequenceStatus.ACTIVE
        self.sequence.save(update_fields=['status'])
        result = sync_active_audience_sequences()
        self.assertEqual(result['checked'], 1)
        self.assertEqual(result['enrolled'], 1)
        self.assertTrue(self.enrolled(lead))

    def test_periodic_sync_is_idempotent(self):
        self.make_lead('first')
        self.assertEqual(sync_active_audience_sequences()['enrolled'], 0)
        self.assertEqual(
            LinkedInSequenceEnrollment.objects.filter(sequence=self.sequence).count(),
            1,
        )

    def test_already_enrolled_lead_is_not_re_added(self):
        lead = self.make_lead('once')
        self.assertEqual(maybe_enroll_lead_in_synced_audiences(lead), [])
        self.assertEqual(
            LinkedInSequenceEnrollment.objects.filter(sequence=self.sequence).count(),
            1,
        )

    def test_synced_leads_get_distinct_slots_on_the_account(self):
        self.sequence.status = LinkedInSequenceStatus.DRAFT
        self.sequence.save(update_fields=['status'])
        for i in range(3):
            self.make_lead(f'slot{i}')
        self.sequence.status = LinkedInSequenceStatus.ACTIVE
        self.sequence.save(update_fields=['status'])
        sync_active_audience_sequences()

        times = list(
            LinkedInSequenceEnrollment.objects.filter(
                sequence=self.sequence
            ).values_list('next_send_at', flat=True)
        )
        self.assertEqual(len(times), 3)
        self.assertEqual(len(set(times)), 3)


class LinkedInEventAudienceTests(TestCase):
    """Audience source "event": everyone captured at the event joins."""

    make_lead = LinkedInAudienceSyncTests.make_lead
    enrolled = LinkedInAudienceSyncTests.enrolled

    def setUp(self):
        LinkedInAudienceSyncTests.setUp(self)
        from django.contrib.auth import get_user_model
        from apps.events.models.event import Event

        owner = get_user_model().objects.create_user(
            email='owner@x.com', password='x'
        )
        self.event = Event.objects.create(
            workspace=self.workspace, name='Summit', owner=owner,
            start_date='2026-09-10', end_date='2026-09-11',
        )
        self.other_event = Event.objects.create(
            workspace=self.workspace, name='Other', owner=owner,
            start_date='2026-10-01', end_date='2026-10-02',
        )
        self.sequence.trigger_conditions = {
            'audience_source': 'event',
            'event_id': str(self.event.id),
            'view_title': 'Event: Summit',
            'audience_sync': True,
        }
        self.sequence.save(update_fields=['trigger_conditions'])

    def make_event_lead(self, slug, event, *, linkedin=True):
        lead = self.make_lead(slug, status='new', linkedin=linkedin)
        Lead.objects.filter(pk=lead.pk).update(event=event)
        lead.refresh_from_db()
        return lead

    def test_periodic_sync_adds_everyone_from_the_event(self):
        at_event = self.make_event_lead('at_event', self.event)
        elsewhere = self.make_event_lead('elsewhere', self.other_event)
        no_profile = self.make_event_lead('no_profile', self.event, linkedin=False)

        sync_active_audience_sequences()

        self.assertTrue(self.enrolled(at_event))
        self.assertFalse(self.enrolled(elsewhere))
        self.assertFalse(self.enrolled(no_profile))

    def test_lead_captured_later_at_the_event_joins(self):
        lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=Person.objects.create(primary_email='late@x.com', full_name='late'),
            email='late@x.com',
            first_name='late',
            linkedin_url='https://linkedin.com/in/late',
        )
        self.assertTrue(self.enrolled(lead))
