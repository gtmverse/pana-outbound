"""An RSVP audience is picked out of Contacts, so the lead behind it is very
often attached to some other event, or to none at all.

Three places assumed the opposite — that lead.event is the campaign's event —
and each one broke the flow in a way no unit test caught, because every fixture
until now built the lead on the campaign's own event. Found live: the
invitation that went out named the wrong event, and the person who had just
been added was missing from "In this campaign".
"""

from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone

from apps.events.models.event import Event
from apps.events.models.invitation import EventInvitation
from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.whatsapp.services.campaign_enrollment import (
    ensure_event_invitation_for_lead,
    ensure_event_invitations_for_leads,
    get_campaign_preview_leads,
)
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

PHONE = '917708272266'


class RsvpFixture(TestCase):
    """Shared setup: a campaign on one event, a lead attached to another."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='rsvpinvite@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='RSVP WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        now = timezone.now()
        self.campaign_event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='The Campaign Event',
            start_datetime=now + timedelta(days=1),
            end_datetime=now + timedelta(days=1, hours=2),
        )
        self.other_event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Some Other Event',
            start_datetime=now + timedelta(days=5),
            end_datetime=now + timedelta(days=5, hours=2),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.campaign_event,
            name='Invite', trigger_type='rsvp_accepted',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='event_invitation',
        )

    def _lead(self, event, phone=PHONE, name='Vignesh'):
        return Lead.objects.create(
            workspace=self.workspace, event=event,
            person=Person.objects.create(full_name=name, primary_phone=phone),
            first_name=name, phone=phone, whatsapp_phone=phone, source='manual',
        )


class RsvpInvitationEventTest(RsvpFixture):
    # --- the invitation belongs to the campaign's event ---

    def test_the_invitation_is_created_on_the_campaigns_event(self):
        # It used to be created on the lead's event, which is a different event
        # entirely — so the invitation the campaign then looked for was not
        # there, and the one it did find was for the wrong occasion.
        lead = self._lead(self.other_event)
        ensure_event_invitation_for_lead(self.campaign, lead)

        invite = EventInvitation.objects.get(phone__contains=PHONE[-10:])
        self.assertEqual(invite.event_id, self.campaign_event.id)

    def test_a_contact_with_no_event_still_gets_an_invitation(self):
        # The normal case for an invite list: a contact captured somewhere else,
        # with no event of their own. The guard skipped them outright, so step 1
        # had nothing to send.
        lead = self._lead(None)
        ensure_event_invitation_for_lead(self.campaign, lead)

        self.assertTrue(
            EventInvitation.objects.filter(event=self.campaign_event).exists(),
        )

    def test_the_bulk_version_agrees_with_the_single_one(self):
        leads = [self._lead(None, phone='919000000001', name='Ada'),
                 self._lead(self.other_event, phone='919000000002', name='Grace')]
        created = ensure_event_invitations_for_leads(self.campaign, leads)

        self.assertEqual(created, 2)
        self.assertEqual(
            EventInvitation.objects.filter(event=self.campaign_event).count(), 2,
        )

    def test_it_does_not_invite_the_same_person_twice(self):
        lead = self._lead(self.other_event)
        ensure_event_invitation_for_lead(self.campaign, lead)
        ensure_event_invitation_for_lead(self.campaign, lead)

        self.assertEqual(EventInvitation.objects.count(), 1)

    # --- step 1 sends that invitation, not another event's ---

    def test_step_one_sends_the_campaigns_invitation(self):
        from apps.whatsapp.tasks import process_whatsapp_campaign_enrollments

        lead = self._lead(self.other_event)
        stale = EventInvitation.objects.create(
            event=self.other_event, phone=PHONE, name='Vignesh', status='invited',
        )
        ensure_event_invitation_for_lead(self.campaign, lead)
        ours = EventInvitation.objects.get(event=self.campaign_event)

        self.campaign.status = 'active'
        self.campaign.save(update_fields=['status'])
        WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=lead, current_step_order=1,
            next_send_at=timezone.now() - timedelta(minutes=1), status='active',
        )

        with patch('apps.whatsapp.tasks.send_event_invitation_task.delay') as send:
            process_whatsapp_campaign_enrollments()

        send.assert_called_once()
        sent_invitation_id = send.call_args[0][0]
        self.assertEqual(sent_invitation_id, ours.id)
        self.assertNotEqual(sent_invitation_id, stale.id)

    # --- who is in the campaign ---

    def test_an_enrolled_lead_from_another_event_is_still_in_the_campaign(self):
        # The preview listed the campaign event's leads only, so somebody added
        # by phone number vanished from "In this campaign" the moment they were
        # added — which reads as the add having failed.
        lead = self._lead(self.other_event)
        WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=lead, status='active',
        )

        rows = get_campaign_preview_leads(self.campaign)
        self.assertIn(lead.id, [r.id for r in rows])
        self.assertTrue([r for r in rows if r.id == lead.id][0].is_enrolled)

    def test_a_lead_with_no_event_at_all_is_still_in_the_campaign(self):
        lead = self._lead(None)
        WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=lead, status='active',
        )

        self.assertIn(lead.id, [r.id for r in get_campaign_preview_leads(self.campaign)])

    def test_a_removed_person_is_not_carried_in_by_the_new_rule(self):
        # Removed is not "in the campaign", and the rule that keeps members
        # visible must not resurrect them.
        lead = self._lead(self.other_event)
        WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=lead, status='removed',
        )

        self.assertNotIn(
            lead.id, [r.id for r in get_campaign_preview_leads(self.campaign)],
        )

    def test_someone_else_s_campaign_does_not_leak_in(self):
        other_campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.other_event,
            name='Theirs', trigger_type='rsvp_accepted',
        )
        lead = self._lead(self.other_event)
        WhatsAppCampaignEnrollment.objects.create(
            campaign=other_campaign, lead=lead, status='active',
        )

        self.assertNotIn(
            lead.id, [r.id for r in get_campaign_preview_leads(self.campaign)],
        )


class HaltAfterUndeliveredInvitationTest(RsvpFixture):
    """Meta accepts the invitation, then its status webhook says it was never
    delivered — a marketing-category cap, a block, a bad number. Found live:
    the send came back 'sent', the enrollment moved on to the RSVP gate, and
    the failure arrived a minute later with the person already parked there.
    """

    def setUp(self):
        super().setUp()
        from apps.whatsapp.models import WhatsAppMessageLog

        self.lead = self._lead(self.other_event)
        self.enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=self.lead,
            current_step_order=2, status='waiting_for_condition',
        )
        self.log = WhatsAppMessageLog.objects.create(
            event=self.campaign_event, campaign=self.campaign,
            recipient_phone=PHONE, template_name='event_invitation',
            status='failed',
            error_message='This message was not delivered to maintain healthy '
                          'ecosystem engagement.',
        )

    def _halt(self, log=None):
        from apps.whatsapp.services.campaign_enrollment import (
            halt_enrollment_after_failed_invitation,
        )
        return halt_enrollment_after_failed_invitation(log or self.log)

    def test_it_stops_someone_waiting_on_a_message_they_never_got(self):
        self.assertTrue(self._halt())
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, 'failed')
        self.assertIsNone(self.enrollment.next_send_at)

    def test_a_later_step_failing_leaves_the_sequence_alone(self):
        # A reminder that fails is a missed message, not a dead end — the
        # thank-you can still land.
        self.log.template_name = 'pre_event_reminder'
        self.log.save(update_fields=['template_name'])

        self.assertFalse(self._halt())
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, 'waiting_for_condition')

    def test_it_leaves_other_campaigns_alone(self):
        other = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.campaign_event,
            name='Other', trigger_type='rsvp_accepted',
        )
        self.log.campaign = other
        self.log.save(update_fields=['campaign'])

        self.assertFalse(self._halt())
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, 'waiting_for_condition')

    def test_it_does_not_reopen_somebody_already_finished(self):
        self.enrollment.status = 'completed'
        self.enrollment.save(update_fields=['status'])

        self.assertFalse(self._halt())
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, 'completed')

    def test_it_matches_a_number_stored_without_its_country_code(self):
        # The log carries what Meta was given; the lead may be on file in an
        # older shape. An exact compare missed them and left them waiting.
        self.lead.phone = '7708272266'
        self.lead.save(update_fields=['phone'])

        self.assertTrue(self._halt())
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, 'failed')

    def test_the_webhook_halts_it_end_to_end(self):
        from apps.whatsapp.services.webhook import process_webhook_payload

        self.log.status = 'sent'
        self.log.message_id = 'wamid.TEST123'
        self.log.save(update_fields=['status', 'message_id'])

        process_webhook_payload({
            'entry': [{'changes': [{'value': {'statuses': [{
                'id': 'wamid.TEST123',
                'status': 'failed',
                'errors': [{'message': 'Not delivered'}],
            }]}}]}],
        })

        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, 'failed')
