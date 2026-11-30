"""An RSVP form on the landing page is a registration, whenever you switch on.

The same person, the same form, the same event used to produce two different
outcomes depending only on whether the campaign happened to be active when they
filled it in. The signal that enrols people as they submit never looked at which
template the form was built from; the catch-up that runs on Activate excluded the
Meetup RSVP templates. An organiser who collected RSVPs first and set the
campaign up afterwards reached none of them, and nothing said so.

Also covered here: consent given through the RSVP template's own checkbox now
records the number it was given for, not just the permission.
"""

from datetime import timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.forms.services.form_templates import create_form_from_template
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.workspaces.models.workspace import Workspace


@override_settings(RATELIMIT_ENABLE=False)
class RsvpFormIsARegistrationTest(TestCase):

    def setUp(self):
        self.user = User.objects.create_user(
            email='rsvpaud@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(
            name='RSVP Audience WS', owner=self.user, is_whatsapp_enabled=True,
        )
        starts_at = timezone.now() + timedelta(days=5)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Audience Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
            end_date=starts_at.date(), end_time=starts_at.time(),
            timezone='UTC', status='active',
            custom_fields_data={'event_participation': 'owned'},
        )

    def _campaign(self, status):
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Reg',
            trigger_type='form_submitted', status=status,
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign, step_order=1,
            template_type='registration_confirmation',
            delay_anchor='previous_step', delay_minutes=0,
        )
        return campaign

    def _submit(self, template_key, phone):
        form = create_form_from_template(
            self.workspace, template_key,
            event=self.event, created_by=self.user, publish=True,
        )
        return APIClient().post(
            f'/api/public/forms/{form.id}/submit/',
            {'data': {
                'f_first_name': 'Asha',
                'f_email': f'{phone}@example.com',
                'f_phone': phone,
                # Giving a WhatsApp number is the opt-in; the tickbox is gone.
                'f_whatsapp': phone,
            }, 'event_id': str(self.event.id)},
            format='json',
        )

    def _activate(self, campaign):
        from apps.whatsapp.tasks import enroll_existing_leads_in_campaign

        campaign.status = 'active'
        campaign.save(update_fields=['status'])
        return enroll_existing_leads_in_campaign(campaign.id)

    # ── the half that was broken ──────────────────────────────────────────

    def test_an_rsvp_form_submitted_before_activation_is_picked_up(self):
        campaign = self._campaign('draft')
        self.assertEqual(self._submit('meetup_rsvp', '919000030001').status_code, 201)

        self._activate(campaign)

        self.assertEqual(
            WhatsAppCampaignEnrollment.objects.filter(campaign=campaign).count(), 1,
            'somebody who RSVPd before the campaign was switched on was left out',
        )

    def test_the_approval_variant_is_picked_up_too(self):
        campaign = self._campaign('draft')
        self.assertEqual(
            self._submit('meetup_rsvp_approval', '919000030002').status_code, 201,
        )

        self._activate(campaign)

        self.assertEqual(
            WhatsAppCampaignEnrollment.objects.filter(campaign=campaign).count(), 1,
        )

    # ── and the halves that already worked must keep working ──────────────

    def test_a_registration_form_before_activation_still_works(self):
        campaign = self._campaign('draft')
        self.assertEqual(
            self._submit('event_registration_full', '919000030003').status_code, 201,
        )

        self._activate(campaign)

        self.assertEqual(
            WhatsAppCampaignEnrollment.objects.filter(campaign=campaign).count(), 1,
        )

    def test_an_rsvp_form_on_a_live_campaign_still_works(self):
        campaign = self._campaign('active')
        self.assertEqual(self._submit('meetup_rsvp', '919000030004').status_code, 201)

        self.assertEqual(
            WhatsAppCampaignEnrollment.objects.filter(campaign=campaign).count(), 1,
        )

    def test_both_orderings_now_agree(self):
        """The point of the fix, stated as one comparison."""
        before = self._campaign('draft')
        self._submit('meetup_rsvp', '919000030005')
        self._activate(before)
        collected_first = WhatsAppCampaignEnrollment.objects.filter(
            campaign=before,
        ).count()

        after = self._campaign('active')
        self._submit('meetup_rsvp', '919000030006')
        switched_on_first = WhatsAppCampaignEnrollment.objects.filter(
            campaign=after,
        ).count()

        self.assertEqual(collected_first, switched_on_first)

    def test_somebody_who_never_submitted_is_not_enrolled(self):
        # The audience is still the people who filled the form in, not everyone
        # attached to the event.
        from apps.leads.models import Person

        campaign = self._campaign('draft')
        Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(
                full_name='Bystander', primary_phone='919000030099',
            ),
            first_name='Bystander', phone='919000030099', source='manual',
        )

        self._activate(campaign)

        self.assertEqual(
            WhatsAppCampaignEnrollment.objects.filter(campaign=campaign).count(), 0,
        )


@override_settings(RATELIMIT_ENABLE=False)
class RsvpConsentRecordsTheNumberTest(TestCase):
    """Ticking the RSVP template's consent box says which number it is for."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='rsvpnum@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(
            name='RSVP Number WS', owner=self.user, is_whatsapp_enabled=True,
        )
        starts_at = timezone.now() + timedelta(days=5)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Number Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
            timezone='UTC', status='active',
            custom_fields_data={'event_participation': 'owned'},
        )

    def _submit(self, phone, *, gives_number):
        form = create_form_from_template(
            self.workspace, 'meetup_rsvp',
            event=self.event, created_by=self.user, publish=True,
        )
        return APIClient().post(
            f'/api/public/forms/{form.id}/submit/',
            {'data': {
                'f_first_name': 'Asha',
                'f_email': f'{phone}@example.com',
                'f_phone': phone,
                # Filling this in is the opt-in, and leaving it blank is how
                # somebody declines. There is no tickbox to tick any more.
                'f_whatsapp': phone if gives_number else '',
            }, 'event_id': str(self.event.id)},
            format='json',
        )

    def test_the_number_given_is_the_number_recorded(self):
        self._submit('919000031001', gives_number=True)

        lead = Lead.objects.get(phone__contains='9000031001')
        self.assertFalse(lead.whatsapp_opt_out)
        self.assertTrue(
            lead.whatsapp_phone,
            'the number was given but not recorded',
        )
        self.assertIn('9000031001', lead.whatsapp_phone)

    def test_leaving_it_blank_leaves_nobody_to_message(self):
        # Not "opted out" — that is a different thing, and the templates no
        # longer map any field to whatsapp_opt_out. Declining to give a number
        # simply means there is no number, which is what makes the person
        # unreachable: enroll_lead_in_campaigns refuses an empty
        # whatsapp_number, and the audience preview marks them skipped.
        self._submit('919000031002', gives_number=False)

        lead = Lead.objects.get(phone__contains='9000031002')
        self.assertFalse(lead.whatsapp_phone)
        self.assertEqual(lead.whatsapp_number, '')
