from django.test import TestCase
from django.utils import timezone
from unittest.mock import patch

from apps.workspaces.models import Workspace
from apps.events.models import Event, EventInvitation
from apps.leads.models import Lead, Person
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignStep,
    WhatsAppCampaignEnrollment,
    TemplateType
)
from apps.whatsapp.signals import rsvp_accepted
from django.contrib.auth import get_user_model

User = get_user_model()

class WhatsAppCampaignEnrollmentTest(TestCase):
    def setUp(self):
        self.user = User.objects.create(email='test@example.com')
        self.workspace = Workspace.objects.create(name='Test Workspace', owner=self.user)
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Test Event',
            start_datetime='2025-01-01T10:00:00Z',
            end_datetime='2025-01-01T11:00:00Z',
        )
        self.person = Person.objects.create(full_name="Test Person", primary_phone='+1234567890')
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=self.person,
            phone='+1234567890',
            whatsapp_phone='+1234567890',
            event=self.event,
            source='manual'
        )

    def test_rsvp_accepted_does_not_auto_enroll_new_campaign(self):
        # 'rsvp_accepted'-trigger campaigns send an event_invitation in their
        # own step 1 — auto-enrolling on *any* accepted invite for this event
        # would re-invite someone who just said yes. These campaigns are
        # manual-enrollment only; the signal must not create a fresh row here.
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name="RSVP Campaign",
            status="active",
            trigger_type="rsvp_accepted",
            trigger_conditions={"event_id": str(self.event.id)}
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign,
            step_order=1,
            delay_minutes=15,
            template_type=TemplateType.EVENT_INVITATION
        )

        invite = EventInvitation.objects.create(
            event=self.event,
            phone='+1234567890',
            name='Test Person',
            status='accepted'
        )

        rsvp_accepted.send(sender=self.__class__, invite=invite)

        enrollment = WhatsAppCampaignEnrollment.objects.filter(lead=self.lead, campaign=campaign).first()
        self.assertIsNone(enrollment)

    def test_rsvp_accepted_unlocks_waiting_enrollment(self):
        # The real, preserved mechanism: a lead already enrolled and paused at
        # a wait_for_condition='rsvp_accepted' step gets unlocked when their
        # invite is accepted.
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name="RSVP Campaign",
            status="active",
            trigger_type="rsvp_accepted",
            trigger_conditions={"event_id": str(self.event.id)}
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign,
            step_order=1,
            template_type=TemplateType.EVENT_INVITATION
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign,
            step_order=2,
            delay_minutes=15,
            wait_for_condition='rsvp_accepted',
            template_type=TemplateType.REGISTRATION_CONFIRMATION
        )
        enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=campaign,
            lead=self.lead,
            current_step_order=2,
            status='waiting_for_condition',
            next_send_at=None,
        )

        invite = EventInvitation.objects.create(
            event=self.event,
            phone='+1234567890',
            name='Test Person',
            status='accepted'
        )

        from datetime import datetime, timezone as dt_timezone
        mock_now = datetime(2025, 1, 1, 9, 0, 0, tzinfo=dt_timezone.utc)

        with patch('django.utils.timezone.now', return_value=mock_now):
            rsvp_accepted.send(sender=self.__class__, invite=invite)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, 'active')
        self.assertEqual(str(enrollment.next_send_at), "2025-01-01 09:15:00+00:00")

    def test_duplicate_signal_does_not_double_unlock(self):
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name="RSVP Campaign",
            status="active",
            trigger_type="rsvp_accepted",
            trigger_conditions={"event_id": str(self.event.id)}
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign,
            step_order=1,
            template_type=TemplateType.EVENT_INVITATION
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign,
            step_order=2,
            delay_minutes=15,
            wait_for_condition='rsvp_accepted',
            template_type=TemplateType.REGISTRATION_CONFIRMATION
        )
        WhatsAppCampaignEnrollment.objects.create(
            campaign=campaign,
            lead=self.lead,
            current_step_order=2,
            status='waiting_for_condition',
            next_send_at=None,
        )

        invite = EventInvitation.objects.create(
            event=self.event,
            phone='+1234567890',
            name='Test Person',
            status='accepted'
        )

        # Fire the signal twice — still exactly one enrollment row, still active.
        rsvp_accepted.send(sender=self.__class__, invite=invite)
        rsvp_accepted.send(sender=self.__class__, invite=invite)

        enrollments = WhatsAppCampaignEnrollment.objects.filter(lead=self.lead, campaign=campaign)
        self.assertEqual(enrollments.count(), 1)
        self.assertEqual(enrollments.first().status, 'active')

    def test_manual_enroll_creates_missing_invitation(self):
        # Regression test: send_event_invitation_task only looks up an
        # EventInvitation by (event_id, phone) — it never creates one.
        # manual_enroll_leads must create it when the campaign has an
        # event_invitation step, or step 1 silently sends nothing.
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name="RSVP Campaign",
            status="active",
            trigger_type="rsvp_accepted",
            trigger_conditions={"event_id": str(self.event.id)}
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign,
            step_order=1,
            delay_minutes=0,
            template_type=TemplateType.EVENT_INVITATION
        )

        from apps.whatsapp.utils import format_phone_for_whatsapp, phone_match_variants

        self.assertFalse(
            EventInvitation.objects.filter(
                event=self.event, phone__in=phone_match_variants(self.lead.phone)
            ).exists()
        )

        from apps.whatsapp.services.campaign_enrollment import manual_enroll_leads
        result = manual_enroll_leads(
            workspace_id=str(self.workspace.id),
            campaign=campaign,
            lead_ids=[str(self.lead.id)],
        )
        self.assertEqual(result['enrolled_count'], 1)

        # The invitation stores the normalized number, not whatever format the
        # lead happened to be saved with — that's what Meta is sent, and what
        # makes the (event, phone) uniqueness meaningful.
        invitation = EventInvitation.objects.filter(
            event=self.event, phone__in=phone_match_variants(self.lead.phone)
        ).first()
        self.assertIsNotNone(invitation)
        self.assertEqual(invitation.status, 'invited')
        self.assertEqual(invitation.phone, format_phone_for_whatsapp(self.lead.phone))

    def test_manual_enroll_skips_invitation_when_no_invitation_step(self):
        # Campaigns without an event_invitation step should not create one.
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name="Form Campaign",
            status="active",
            trigger_type="form_submitted",
            trigger_conditions={"event_id": str(self.event.id)}
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign,
            step_order=1,
            delay_minutes=0,
            template_type=TemplateType.REGISTRATION_CONFIRMATION
        )

        from apps.whatsapp.services.campaign_enrollment import manual_enroll_leads
        manual_enroll_leads(
            workspace_id=str(self.workspace.id),
            campaign=campaign,
            lead_ids=[str(self.lead.id)],
        )

        self.assertFalse(
            EventInvitation.objects.filter(event=self.event, phone=self.lead.phone).exists()
        )

    def test_no_matching_campaign_no_enrollment(self):
        # Create an active campaign but for a different trigger type
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name="Form Campaign",
            status="active",
            trigger_type="form_submitted",
            trigger_conditions={"event_id": str(self.event.id)}
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign,
            step_order=1,
            delay_minutes=0,
            template_type=TemplateType.REGISTRATION_CONFIRMATION
        )

        invite = EventInvitation.objects.create(
            event=self.event,
            phone='+1234567890',
            name='Test Person',
            status='accepted'
        )

        # Fire the rsvp_accepted signal
        rsvp_accepted.send(sender=self.__class__, invite=invite)

        # Verify NO enrollment exists
        enrollments = WhatsAppCampaignEnrollment.objects.filter(lead=self.lead, campaign=campaign)
        self.assertEqual(enrollments.count(), 0)
