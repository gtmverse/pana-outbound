"""Three ways somebody ends up in a registration campaign, and all three must agree.

An organiser can arrive at the same place by three routes:

  switch the campaign on, then let people register;
  collect registrations first, then switch it on;
  or not have a campaign at all while people register, and build one afterwards.

Whichever they did, the people who filled the form in are the audience. This was
not true until recently: the catch-up excluded the Meetup RSVP templates while
the live signal never looked at the template at all, so route one enrolled people
that routes two and three quietly dropped.

Kept as a set rather than folded into the other files because the claim is the
agreement between them, and that is only visible side by side.
"""

from datetime import timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.forms.services.form_templates import create_form_from_template
from apps.users.models.user import User
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


@override_settings(RATELIMIT_ENABLE=False)
class ThreeWaysInTest(TestCase):

    def setUp(self):
        self.user = User.objects.create_user(
            email='threeways@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(
            name='Three Ways WS', owner=self.user, is_whatsapp_enabled=True,
        )
        # Route three builds the campaign through the API, which checks membership.
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace,
            role='owner', is_active=True,
        )
        starts_at = timezone.now() + timedelta(days=7)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Three Ways Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
            end_date=starts_at.date(), end_time=starts_at.time(),
            timezone='UTC', status='active',
            custom_fields_data={'event_participation': 'owned'},
        )
        self.staff = APIClient()
        self.staff.force_authenticate(user=self.user)

    # ── the moving parts ──────────────────────────────────────────────────

    def _campaign_row(self, status):
        """A campaign built directly, for the routes that need one up front."""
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

    def _create_campaign_through_the_api(self):
        """Route three: the campaign does not exist until now."""
        self.staff.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/',
            {
                'name': 'Built Afterwards',
                'event': str(self.event.id),
                'trigger_type': 'form_submitted',
                'status': 'active',
            },
            format='json',
        )
        return WhatsAppCampaign.objects.get(name='Built Afterwards')

    def _activate(self, campaign):
        from apps.whatsapp.tasks import enroll_existing_leads_in_campaign

        campaign.status = 'active'
        campaign.save(update_fields=['status'])
        enroll_existing_leads_in_campaign(campaign.id)

    def _register(self, template_key, phone):
        form = create_form_from_template(
            self.workspace, template_key,
            event=self.event, created_by=self.user, publish=True,
        )
        resp = APIClient().post(
            f'/api/public/forms/{form.id}/submit/',
            {'data': {
                'f_first_name': 'Asha',
                'f_email': f'{phone}@example.com',
                'f_phone': phone,
                # Giving a WhatsApp number is the whole opt-in now. The consent
                # tickbox that used to sit under the phone field is gone, and
                # `phone` is no longer a fallback for it.
                'f_whatsapp': phone,
            }, 'event_id': str(self.event.id)},
            format='json',
        )
        self.assertEqual(resp.status_code, 201, resp.data)

    def _enrolled(self, campaign):
        return WhatsAppCampaignEnrollment.objects.filter(campaign=campaign).count()

    # ── route one: campaign first ─────────────────────────────────────────

    def test_registration_form_while_the_campaign_is_live(self):
        campaign = self._campaign_row('active')
        self._register('event_registration_full', '919000077001')

        self.assertEqual(self._enrolled(campaign), 1)

    def test_rsvp_form_while_the_campaign_is_live(self):
        campaign = self._campaign_row('active')
        self._register('meetup_rsvp', '919000077002')

        self.assertEqual(self._enrolled(campaign), 1)

    # ── route two: register first, switch on afterwards ───────────────────

    def test_registration_form_then_activate(self):
        campaign = self._campaign_row('draft')
        self._register('event_registration_full', '919000077003')
        self.assertEqual(self._enrolled(campaign), 0, 'a draft must send nothing')

        self._activate(campaign)

        self.assertEqual(self._enrolled(campaign), 1)

    def test_rsvp_form_then_activate(self):
        campaign = self._campaign_row('draft')
        self._register('meetup_rsvp', '919000077004')

        self._activate(campaign)

        self.assertEqual(self._enrolled(campaign), 1)

    # ── route three: no campaign at all until afterwards ──────────────────

    def test_registration_form_then_build_the_campaign(self):
        self._register('event_registration_full', '919000077005')
        self.assertEqual(
            WhatsAppCampaign.objects.filter(event=self.event).count(), 0,
            'this route starts with no campaign on the event',
        )

        campaign = self._create_campaign_through_the_api()

        self.assertEqual(self._enrolled(campaign), 1)

    def test_rsvp_form_then_build_the_campaign(self):
        self._register('meetup_rsvp', '919000077006')

        campaign = self._create_campaign_through_the_api()

        self.assertEqual(self._enrolled(campaign), 1)

    # ── the claim the whole file exists to make ───────────────────────────

    def test_all_three_routes_reach_the_same_person(self):
        live = self._campaign_row('active')
        self._register('meetup_rsvp', '919000077101')
        route_one = self._enrolled(live)

        drafted = self._campaign_row('draft')
        self._register('meetup_rsvp', '919000077102')
        self._activate(drafted)
        route_two = WhatsAppCampaignEnrollment.objects.filter(
            campaign=drafted, lead__phone__contains='9000077102',
        ).count()

        self._register('meetup_rsvp', '919000077103')
        built = self._create_campaign_through_the_api()
        route_three = WhatsAppCampaignEnrollment.objects.filter(
            campaign=built, lead__phone__contains='9000077103',
        ).count()

        self.assertEqual([route_one, route_two, route_three], [1, 1, 1])

    # ── and the audience is still only form submitters ────────────────────

    def test_a_walk_in_is_not_swept_up_by_any_route(self):
        from apps.leads.models import Person
        from apps.leads.models.lead import Lead

        Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(
                full_name='Walkin', primary_phone='919000077200',
            ),
            first_name='Walkin', phone='919000077200', source='manual',
        )

        campaign = self._create_campaign_through_the_api()

        self.assertEqual(
            self._enrolled(campaign), 0,
            'somebody who never filled the form in was messaged anyway',
        )
