"""What a campaign aimed at people who have already registered achieved.

`registered_after_message` cannot answer it. A form_submitted campaign enrols
people *because* they registered, so the submission always predates the
enrolment by a fraction of a second, and registration_outcome — which counts
only submissions dated at or after it — is structurally zero. Reporting that as
a result is the same mistake as showing RSVP tiles on a campaign that never
sends an invitation.

These cover what replaced it: did they turn up, did the pass reach them, and
whose reminder was dropped because its moment had gone.
"""

from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from apps.events.models.event import Event
from apps.leads.models import Person
from apps.leads.models.activity import LeadActivity
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.whatsapp.models.message_log import WhatsAppMessageLog
from apps.whatsapp.services.campaign_outcomes import (
    enrollments_for_outcome,
    registration_outcomes,
)
from apps.workspaces.models.workspace import Workspace


class RegistrationOutcomesTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='reg-outcomes@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Reg WS')
        starts_at = timezone.now() + timedelta(days=7)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Reg Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Reg C',
            trigger_type='form_submitted', status='active',
        )
        for order, template in (
            (1, 'registration_confirmation'),
            (2, 'pre_event_reminder'),
            (3, 'post_event_thank_you'),
        ):
            WhatsAppCampaignStep.objects.create(
                campaign=self.campaign, step_order=order, template_type=template,
            )

    def _enrol(self, tag, *, status='completed', step=3):
        phone = '9190000{:05d}'.format(tag)
        lead = Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name=str(tag), primary_phone=phone),
            first_name=str(tag), phone=phone, whatsapp_phone=phone,
            source='form',
        )
        enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=lead, status=status,
            current_step_order=step,
        )
        return lead, enrollment, phone

    def _log(self, phone, template, status='delivered'):
        return WhatsAppMessageLog.objects.create(
            campaign=self.campaign, event=self.event, recipient_phone=phone,
            template_name=template, status=status,
        )

    def _checkin(self, lead, event_id=None):
        return LeadActivity.objects.create(
            lead=lead, action='event_checkin', details='in',
            changes={'event_id': event_id or str(self.event.id)},
        )

    def _outcomes(self):
        return registration_outcomes(
            self.campaign,
            WhatsAppCampaignEnrollment.objects.filter(campaign=self.campaign),
        )

    def _enrollments(self):
        return WhatsAppCampaignEnrollment.objects.filter(campaign=self.campaign)

    # ------------------------------------------------------------- attendance

    def test_counts_only_the_enrolled_people_who_checked_in(self):
        came, _, _ = self._enrol(1)
        self._enrol(2)
        self._checkin(came)

        out = self._outcomes()
        self.assertEqual(out['attended'], 1)
        self.assertEqual(out['attendance_pct'], 50.0)

    def test_a_checkin_at_another_event_does_not_count(self):
        lead, _, _ = self._enrol(1)
        self._checkin(lead, event_id='some-other-event')

        self.assertEqual(self._outcomes()['attended'], 0)

    def test_says_whether_this_event_records_checkins_at_all(self):
        # Without this the tile repeats the mistake the RSVP tiles made here: an
        # organiser who never scans anybody in reads a hard 0 as "nobody came".
        lead, _, _ = self._enrol(1)
        self.assertFalse(self._outcomes()['checkin_recorded'])

        self._checkin(lead)
        self.assertTrue(self._outcomes()['checkin_recorded'])

    # ---------------------------------------------------------- pass delivery

    def test_the_pass_counts_only_once_it_reached_the_handset(self):
        _, _, sent_only = self._enrol(1)
        _, _, delivered = self._enrol(2)
        _, _, read = self._enrol(3)

        self._log(sent_only, 'registration_confirmation', status='sent')
        self._log(delivered, 'registration_confirmation', status='delivered')
        self._log(read, 'registration_confirmation', status='read')

        # 'sent' means handed to Meta, not received — not a delivered pass.
        self.assertEqual(self._outcomes()['pass_delivered'], 2)

    def test_another_template_is_not_mistaken_for_the_pass(self):
        _, _, phone = self._enrol(1)
        self._log(phone, 'pre_event_reminder', status='read')

        self.assertEqual(self._outcomes()['pass_delivered'], 0)

    # -------------------------------------------------------- missed reminder

    def test_a_completed_enrolment_with_no_reminder_log_is_a_miss(self):
        # The skip leaves no trace but the absent row: step_window_missed
        # advances the sequence and writes only a log line.
        self._enrol(1)

        self.assertEqual(self._outcomes()['reminder_missed'], 1)

    def test_a_reminder_that_was_sent_is_not_a_miss(self):
        _, _, phone = self._enrol(1)
        self._log(phone, 'pre_event_reminder', status='sent')

        self.assertEqual(self._outcomes()['reminder_missed'], 0)

    def test_somebody_still_short_of_the_reminder_has_not_missed_it(self):
        self._enrol(1, status='active', step=1)

        self.assertEqual(self._outcomes()['reminder_missed'], 0)

    def test_somebody_who_opted_out_did_not_miss_it(self):
        # They asked for it to stop. That is not the campaign dropping a step.
        self._enrol(1, status='unsubscribed')

        self.assertEqual(self._outcomes()['reminder_missed'], 0)

    def test_a_campaign_with_no_reminder_step_reports_none_missed(self):
        WhatsAppCampaignStep.objects.filter(
            campaign=self.campaign, template_type='pre_event_reminder',
        ).delete()
        self._enrol(1)

        self.assertEqual(self._outcomes()['reminder_missed'], 0)

    # ------------------------------------------------------------------ shape

    def test_an_empty_campaign_returns_zeros_not_an_error(self):
        out = self._outcomes()

        self.assertEqual(out['attended'], 0)
        self.assertEqual(out['pass_delivered'], 0)
        self.assertEqual(out['reminder_missed'], 0)
        self.assertFalse(out['checkin_recorded'])

    def test_the_drill_downs_list_the_people_behind_each_tile(self):
        # A number on its own is not something anyone can act on.
        came, _, phone = self._enrol(1)
        self._checkin(came)
        self._log(phone, 'registration_confirmation', status='read')
        self._log(phone, 'pre_event_reminder', status='read')
        missed, _, _ = self._enrol(2)

        qs = self._enrollments()
        self.assertEqual(
            enrollments_for_outcome(self.campaign, qs, 'attended').count(), 1,
        )
        self.assertEqual(
            enrollments_for_outcome(self.campaign, qs, 'pass_delivered').count(), 1,
        )
        self.assertEqual(
            [
                e.lead_id
                for e in enrollments_for_outcome(self.campaign, qs, 'reminder_missed')
            ],
            [missed.id],
        )
