"""The two ways someone registering ends up in a registration campaign.

1. Campaign already active when they submit — the form_submitted signal enrols
   them on the way in.
2. Campaign still a draft when they submit — they show up in the Audience tab
   unenrolled, and pressing Activate backfills them.

Between them nobody who registered can be missed, which matters because the
Audience tab offers a registration campaign no button to add anyone by hand.
"""

from unittest.mock import patch

from django.test import TestCase

from apps.events.models.event import Event
from apps.forms.models import Form, FormModule, FormStatus, FormSubmission
from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
    TemplateType,
)
from apps.whatsapp.services.campaign_enrollment import get_campaign_preview_leads
from apps.whatsapp.signals import form_submitted as wa_form_submitted
from apps.whatsapp.tasks import enroll_existing_leads_in_campaign
from apps.workspaces.models.workspace import Workspace


class RegistrationJourneyTest(TestCase):
    def setUp(self):
        self.user = User.objects.create(email='journey@example.com')
        self.workspace = Workspace.objects.create(
            name='Journey WS', owner=self.user, is_whatsapp_enabled=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Journey Event',
            start_datetime='2026-01-01T10:00:00Z',
            end_datetime='2026-01-01T11:00:00Z',
        )
        self.form = Form.objects.create(
            workspace=self.workspace,
            name='Registration',
            module=FormModule.LEADS,
            status=FormStatus.PUBLISHED,
            settings={
                'form_template_key': 'event_registration_full',
                'default_event_id': str(self.event.id),
            },
        )

    def _campaign(self, status):
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name='Registration campaign',
            status=status,
            trigger_type='form_submitted',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign,
            step_order=1,
            template_type=TemplateType.REGISTRATION_CONFIRMATION,
            delay_days=0, delay_hours=0, delay_minutes=0,
            delay_anchor='previous_step',
        )
        return campaign

    def _registers(self, name, phone='919000000001'):
        """Someone fills the form in: a submission against the event, and the
        lead the auto-convert makes from it."""
        lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=Person.objects.create(full_name=name, primary_phone=phone),
            first_name=name,
            phone=phone,
            # The form asks for this separately now, and it is the only thing
            # Lead.whatsapp_number reads — a registrant without it is somebody
            # no campaign can message.
            whatsapp_phone=phone,
            source='form',
        )
        submission = FormSubmission.objects.create(
            form=self.form,
            event=self.event,
            lead=lead,
            converted_to_lead=True,
            data={},
        )
        return lead, submission

    def _listed(self, campaign):
        return set(
            get_campaign_preview_leads(campaign).values_list('first_name', flat=True)
        )

    def _enrolled(self, campaign):
        return set(
            WhatsAppCampaignEnrollment.objects
            .filter(campaign=campaign)
            .values_list('lead__first_name', flat=True)
        )

    # --- 1. active when they register ----------------------------------

    def test_registering_into_an_active_campaign_enrols_you(self):
        campaign = self._campaign('active')
        lead, submission = self._registers('Ada')

        wa_form_submitted.send(
            sender=self.__class__, submission=submission, lead=lead,
        )

        self.assertIn('Ada', self._enrolled(campaign))

    # --- 2. still a draft when they register ---------------------------

    def test_registering_into_a_draft_campaign_enrols_nobody_yet(self):
        campaign = self._campaign('draft')
        lead, submission = self._registers('Grace')

        wa_form_submitted.send(
            sender=self.__class__, submission=submission, lead=lead,
        )

        self.assertEqual(self._enrolled(campaign), set())

    def test_they_still_show_up_in_the_audience_tab(self):
        # Otherwise the organiser cannot see who is waiting on Activate.
        campaign = self._campaign('draft')
        self._registers('Grace')

        self.assertIn('Grace', self._listed(campaign))

    def test_activating_backfills_everyone_who_registered_while_it_was_draft(self):
        campaign = self._campaign('draft')
        lead, submission = self._registers('Grace')
        wa_form_submitted.send(
            sender=self.__class__, submission=submission, lead=lead,
        )
        self.assertEqual(self._enrolled(campaign), set())

        campaign.status = 'active'
        campaign.save(update_fields=['status'])
        enroll_existing_leads_in_campaign(campaign.id)

        self.assertIn('Grace', self._enrolled(campaign))

    def test_the_backfill_needs_no_opt_in(self):
        # It used to sit behind a checkbox that the builder no longer shows, so
        # leaving the check in place meant activation silently enrolled nobody.
        campaign = self._campaign('draft')
        self.assertEqual(campaign.trigger_conditions, {})
        self._registers('Grace')

        campaign.status = 'active'
        campaign.save(update_fields=['status'])
        enroll_existing_leads_in_campaign(campaign.id)

        self.assertIn('Grace', self._enrolled(campaign))

    # --- the two together ----------------------------------------------

    def test_nobody_is_enrolled_twice_when_both_paths_could_apply(self):
        campaign = self._campaign('active')
        lead, submission = self._registers('Ada')
        wa_form_submitted.send(
            sender=self.__class__, submission=submission, lead=lead,
        )

        # Re-activating (pause → active) runs the backfill again.
        enroll_existing_leads_in_campaign(campaign.id)

        self.assertEqual(
            WhatsAppCampaignEnrollment.objects.filter(
                campaign=campaign, lead=lead,
            ).count(),
            1,
        )

    def test_a_walk_in_is_reached_by_neither_path(self):
        # No submission behind them, so no registration confirmation is owed.
        campaign = self._campaign('draft')
        Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=Person.objects.create(full_name='Walkin', primary_phone='919000000009'),
            first_name='Walkin',
            phone='919000000009',
            # Reachable on WhatsApp, deliberately: without this they would be
            # left out for having no number, and the test would pass without
            # ever proving the thing it is named for.
            whatsapp_phone='919000000009',
            source='manual',
        )

        campaign.status = 'active'
        campaign.save(update_fields=['status'])
        enroll_existing_leads_in_campaign(campaign.id)

        self.assertNotIn('Walkin', self._listed(campaign))
        self.assertNotIn('Walkin', self._enrolled(campaign))

    # --- 3. no campaign at all when they register ----------------------

    def test_registering_with_no_campaign_yet_sends_nothing(self):
        # The signal fires and finds nothing to enrol into. Registration itself
        # still works — this only says no WhatsApp goes out.
        lead, submission = self._registers('Later')

        wa_form_submitted.send(
            sender=self.__class__, submission=submission, lead=lead,
        )

        self.assertEqual(WhatsAppCampaignEnrollment.objects.count(), 0)

    def test_a_campaign_built_afterwards_still_picks_them_up(self):
        # The backfill is built from submissions against the event, so it does
        # not care that the campaign did not exist when they registered.
        lead, submission = self._registers('Later')
        wa_form_submitted.send(
            sender=self.__class__, submission=submission, lead=lead,
        )

        campaign = self._campaign('active')
        enroll_existing_leads_in_campaign(campaign.id)

        self.assertIn('Later', self._enrolled(campaign))


    # --- 4. the campaign is the only sender ------------------------------

    @patch('apps.whatsapp.tasks.send_registration_confirmation_task.delay')
    def test_issuing_the_pass_sends_no_whatsapp(self, mock_delay):
        """Verified live 2026-09-04: the registrant got two confirmations.

        The pass path used to send this template with no campaign id and the
        campaign's step 1 sent it with one; the message log de-duplicates per
        campaign, so those were two rows and both went out. Rather than teach
        one sender about the other, there is now one sender. WhatsApp also no
        longer happens on an event nobody built a campaign for.
        """
        self._campaign('active')
        self._registers('Ada')

        mock_delay.assert_not_called()

    @patch('apps.whatsapp.tasks.send_registration_confirmation_task.delay')
    def test_it_sends_nothing_even_with_no_campaign_at_all(self, mock_delay):
        # This is the point of the change: no campaign, no WhatsApp. The
        # organiser decides, rather than every event with Meta credentials
        # messaging every registrant.
        self._registers('Ada')

        mock_delay.assert_not_called()

    @patch('apps.whatsapp.tasks.send_registration_confirmation_task.delay')
    def test_a_draft_campaign_sends_nothing_either(self, mock_delay):
        self._campaign('draft')
        self._registers('Ada')

        mock_delay.assert_not_called()

    @patch('apps.whatsapp.tasks.send_registration_confirmation_task.delay')
    def test_registering_first_and_activating_after_confirms_once(self, mock_delay):
        """The order an organiser actually works in: put the form up, let people
        register, build the campaign afterwards. Activation backfills them, and
        that is the only thing that ever reaches them — nothing was sent at
        registration time, and nothing sends it twice."""
        from apps.whatsapp.tasks import (
            enroll_existing_leads_in_campaign,
            process_whatsapp_campaign_enrollments,
        )

        self._registers('Ada')
        self._registers('Grace', phone='919000000002')
        mock_delay.assert_not_called()          # nobody has heard anything yet

        campaign = self._campaign('active')
        enroll_existing_leads_in_campaign(campaign.id)
        process_whatsapp_campaign_enrollments()

        self.assertEqual(mock_delay.call_count, 2)

        # And a second tick must not confirm them all over again.
        process_whatsapp_campaign_enrollments()
        self.assertEqual(mock_delay.call_count, 2)

    @patch('apps.whatsapp.tasks.send_registration_confirmation_task.delay')
    def test_activation_leaves_out_anyone_it_cannot_message(self, mock_delay):
        from apps.whatsapp.tasks import (
            enroll_existing_leads_in_campaign,
            process_whatsapp_campaign_enrollments,
        )

        self._registers('Ada')
        optout, _ = self._registers('Quiet', phone='919000000003')
        optout.whatsapp_opt_out = True
        optout.save(update_fields=['whatsapp_opt_out'])

        campaign = self._campaign('active')
        enroll_existing_leads_in_campaign(campaign.id)
        process_whatsapp_campaign_enrollments()

        self.assertEqual(mock_delay.call_count, 1)

    @patch('apps.whatsapp.tasks.send_registration_confirmation_task.delay')
    def test_the_confirmation_arrives_once_the_campaign_runs(self, mock_delay):
        # Removing the pass path must not remove the message — it moves it to
        # the campaign, which is the whole point.
        from apps.whatsapp.tasks import process_whatsapp_campaign_enrollments

        from apps.whatsapp.services.campaign_enrollment import (
            enroll_lead_in_campaigns,
        )

        campaign = self._campaign('active')
        lead, _ = self._registers('Ada')
        # _registers builds the rows directly; the real view reaches enrolment
        # through the form_submitted signal.
        enroll_lead_in_campaigns(lead, self.workspace, self.event, 'form_submitted')
        process_whatsapp_campaign_enrollments()

        mock_delay.assert_called_once()
        self.assertEqual(mock_delay.call_args[0][3], campaign.id)
