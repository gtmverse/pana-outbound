"""The analytics answer the organiser's actual question.

The panel counted activity — sent, delivered, read, and the enrolment pipeline.
All true, and none of it an answer to "did WhatsApp fill my event?". These cover
the outcomes: who opted out, who answered the invitation, and how many of the
people we messaged went on to register.
"""

from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.events.models.invitation import EventInvitation
from apps.forms.models import Form, FormSubmission
from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.whatsapp.services.campaign_outcomes import (
    build_campaign_outcomes,
    registration_outcome,
    rsvp_outcomes,
)
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


class CampaignOutcomesTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='outcomes@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Outcomes WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='admin', is_active=True,
        )
        starts_at = timezone.now() + timedelta(days=7)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Outcomes Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='C',
            trigger_type='rsvp_accepted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='event_invitation',
        )
        self.form = Form.objects.create(
            workspace=self.workspace, name='Reg Form', status='published',
        )

    def _enrol(self, tag, *, status='active'):
        phone = f'9190000{tag:05d}'
        lead = Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name=str(tag), primary_phone=phone),
            first_name=str(tag), phone=phone, whatsapp_phone=phone, source='manual',
        )
        enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=lead, status=status,
        )
        return lead, enrollment, phone

    def _enrollments(self):
        return WhatsAppCampaignEnrollment.objects.filter(campaign=self.campaign)

    def _register(self, lead, *, when=None):
        submission = FormSubmission.objects.create(
            form=self.form, event=self.event, lead=lead,
            data={}, converted_to_lead=True,
        )
        if when is not None:
            FormSubmission.objects.filter(pk=submission.pk).update(submitted_at=when)
        return submission

    # ── opt-outs ──────────────────────────────────────────────────────────

    def test_opt_outs_are_counted(self):
        self._enrol(1)
        self._enrol(2, status='unsubscribed')
        self._enrol(3, status='unsubscribed')

        self.assertEqual(
            build_campaign_outcomes(self.campaign, self._enrollments())['opted_out'],
            2,
        )

    # ── RSVP ──────────────────────────────────────────────────────────────

    def test_rsvp_replies_are_split_by_answer(self):
        _, _, p1 = self._enrol(1)
        _, _, p2 = self._enrol(2)
        _, _, p3 = self._enrol(3)
        for phone, status in ((p1, 'accepted'), (p2, 'declined'), (p3, 'invited')):
            EventInvitation.objects.create(
                event=self.event, phone=phone, name='x', status=status,
            )

        result = rsvp_outcomes(self.campaign, self._enrollments())

        self.assertEqual(result['accepted'], 1)
        self.assertEqual(result['declined'], 1)
        self.assertEqual(result['no_response'], 1)

    def test_another_campaigns_replies_are_not_counted(self):
        # Two campaigns on one event must not report each other's numbers.
        _, _, mine = self._enrol(1)
        EventInvitation.objects.create(
            event=self.event, phone=mine, name='mine', status='accepted',
        )
        EventInvitation.objects.create(
            event=self.event, phone='919999999999', name='theirs', status='accepted',
        )

        self.assertEqual(rsvp_outcomes(self.campaign, self._enrollments())['accepted'], 1)

    def test_a_whatsapp_only_number_is_matched(self):
        lead, _, _ = self._enrol(1)
        lead.phone = ''
        lead.whatsapp_phone = '919000000055'
        lead.save(update_fields=['phone', 'whatsapp_phone'])
        EventInvitation.objects.create(
            event=self.event, phone='919000000055', name='x', status='accepted',
        )

        self.assertEqual(rsvp_outcomes(self.campaign, self._enrollments())['accepted'], 1)

    def test_no_invitations_is_all_zero_not_an_error(self):
        self._enrol(1)
        result = rsvp_outcomes(self.campaign, self._enrollments())
        self.assertEqual(result['accepted'], 0)
        self.assertEqual(result['no_response'], 0)

    # ── registration / conversion ─────────────────────────────────────────

    def test_registrations_after_enrolment_are_counted(self):
        lead_a, _, _ = self._enrol(1)
        lead_b, _, _ = self._enrol(2)
        self._enrol(3)
        self._register(lead_a)
        self._register(lead_b)

        result = registration_outcome(self.campaign, self._enrollments())

        self.assertEqual(result['registered_after_message'], 2)
        self.assertAlmostEqual(result['conversion_pct'], 66.7, places=1)

    def test_a_registration_from_before_enrolment_does_not_count(self):
        """The honesty test.

        A campaign aimed at people who had already registered would otherwise
        report 100% conversion for having done nothing.
        """
        lead, enrollment, _ = self._enrol(1)
        self._register(lead, when=enrollment.enrolled_at - timedelta(days=1))

        result = registration_outcome(self.campaign, self._enrollments())

        self.assertEqual(result['registered_after_message'], 0)
        self.assertEqual(result['conversion_pct'], 0)

    def test_a_registration_for_another_event_does_not_count(self):
        lead, _, _ = self._enrol(1)
        other = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Other',
            start_date=self.event.start_date, start_time=self.event.start_time,
        )
        FormSubmission.objects.create(
            form=self.form, event=other, lead=lead, data={},
        )

        self.assertEqual(
            registration_outcome(self.campaign, self._enrollments())[
                'registered_after_message'
            ],
            0,
        )

    def test_an_empty_campaign_does_not_divide_by_zero(self):
        result = registration_outcome(self.campaign, self._enrollments())
        self.assertEqual(result['registered_after_message'], 0)
        self.assertEqual(result['conversion_pct'], 0)


class OutcomesApiTest(TestCase):
    """The endpoint returns the outcome block the panel renders."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='outapi@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='OutApi WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='admin', is_active=True,
        )
        self.client.force_authenticate(user=self.user)
        starts_at = timezone.now() + timedelta(days=7)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='OutApi Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='C',
            trigger_type='form_submitted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='registration_confirmation',
        )

    def test_the_analytics_response_carries_outcomes(self):
        resp = self.client.get(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/'
            f'{self.campaign.id}/analytics/'
        )

        self.assertEqual(resp.status_code, 200)
        outcomes = resp.data['outcomes']
        for key in ('opted_out', 'rsvp', 'registered_after_message', 'conversion_pct'):
            self.assertIn(key, outcomes)
        for key in ('accepted', 'declined', 'no_response'):
            self.assertIn(key, outcomes['rsvp'])

    def test_the_existing_blocks_are_untouched(self):
        # Adding outcomes must not shift what the panel already reads.
        resp = self.client.get(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/'
            f'{self.campaign.id}/analytics/'
        )

        self.assertIn('pipeline', resp.data)
        self.assertIn('overall_metrics', resp.data)
        self.assertIn('steps_metrics', resp.data)


class OutcomeAudienceTest(TestCase):
    """A count is something to read; a list is something to act on."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='audience@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Audience WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='admin', is_active=True,
        )
        self.client.force_authenticate(user=self.user)
        starts_at = timezone.now() + timedelta(days=7)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Aud Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='C',
            trigger_type='rsvp_accepted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='event_invitation',
        )
        self.form = Form.objects.create(
            workspace=self.workspace, name='F', status='published',
        )

    def _person(self, tag, name, *, status='active'):
        phone = f'9190001{tag:04d}'
        lead = Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name=name, primary_phone=phone),
            first_name=name, phone=phone, whatsapp_phone=phone,
            email=f'{name}@x.com',
            company='Acme', source='manual',
        )
        WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=lead, status=status,
        )
        return lead, phone

    def _fetch(self, outcome):
        return self.client.get(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/'
            f'{self.campaign.id}/outcome-audience/?outcome={outcome}'
        )

    def _names(self, resp):
        rows = resp.data.get('results', resp.data)
        return {r['name'] for r in rows}

    def test_opted_out_lists_the_right_people(self):
        self._person(1, 'Asha', status='unsubscribed')
        self._person(2, 'Bala')

        resp = self._fetch('opted_out')

        self.assertEqual(resp.status_code, 200)
        self.assertEqual(self._names(resp), {'Asha'})

    def test_registered_lists_only_those_who_registered_after_enrolment(self):
        lead_a, _ = self._person(1, 'Asha')
        lead_b, _ = self._person(2, 'Bala')
        self._person(3, 'Chitra')
        FormSubmission.objects.create(
            form=self.form, event=self.event, lead=lead_a, data={},
        )
        old = FormSubmission.objects.create(
            form=self.form, event=self.event, lead=lead_b, data={},
        )
        FormSubmission.objects.filter(pk=old.pk).update(
            submitted_at=timezone.now() - timedelta(days=30),
        )

        self.assertEqual(self._names(self._fetch('registered')), {'Asha'})

    def test_rsvp_answers_are_split(self):
        _, p1 = self._person(1, 'Asha')
        _, p2 = self._person(2, 'Bala')
        _, p3 = self._person(3, 'Chitra')
        for phone, status in ((p1, 'accepted'), (p2, 'declined'), (p3, 'invited')):
            EventInvitation.objects.create(
                event=self.event, phone=phone, name='x', status=status,
            )

        self.assertEqual(self._names(self._fetch('rsvp_accepted')), {'Asha'})
        self.assertEqual(self._names(self._fetch('rsvp_declined')), {'Bala'})
        self.assertEqual(self._names(self._fetch('rsvp_no_response')), {'Chitra'})

    def test_no_response_excludes_people_who_were_never_invited(self):
        # Otherwise it would sweep in everybody the campaign has not reached.
        self._person(1, 'Asha')

        self.assertEqual(self._names(self._fetch('rsvp_no_response')), set())

    def test_the_row_carries_what_a_person_needs_to_act(self):
        self._person(1, 'Asha', status='unsubscribed')

        rows = self._fetch('opted_out').data
        row = rows.get('results', rows)[0]

        self.assertEqual(row['name'], 'Asha')
        self.assertTrue(row['phone'])
        self.assertEqual(row['email'], 'Asha@x.com')
        self.assertEqual(row['company'], 'Acme')

    def test_the_number_is_not_masked_for_the_owning_workspace(self):
        # Masking is for the log stream, which leaves the building. A number
        # the organiser cannot see is a number they cannot call.
        _, phone = self._person(1, 'Asha', status='unsubscribed')

        rows = self._fetch('opted_out').data
        row = rows.get('results', rows)[0]

        self.assertNotIn('*', row['phone'])

    def test_an_unknown_outcome_is_rejected(self):
        resp = self._fetch('something_made_up')

        self.assertEqual(resp.status_code, 400)
        self.assertIn('allowed', resp.data)

    def test_another_workspace_cannot_read_this_campaign(self):
        outsider = User.objects.create_user(
            email='aud-outsider@example.com', password='password',
        )
        self.client.force_authenticate(user=outsider)

        self.assertIn(self._fetch('opted_out').status_code, (403, 404))
