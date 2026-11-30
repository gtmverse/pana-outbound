"""Switching a built campaign's trigger has to reconcile its steps both ways.

An rsvp_accepted campaign opens with an Event Invitation; a form_submitted one
must not carry that step at all — _validate_step_rules rejects the combination.
Only the rsvp direction used to be handled, so a campaign switched back kept
four steps where the trigger calls for three, in a sequence its own API refuses.
"""

from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.users.models.user import User
from apps.whatsapp.models.campaign import WhatsAppCampaign
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


class CampaignTriggerSwitchTest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='trigger@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Trigger WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        self.client.force_authenticate(user=self.user)
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Trigger Event',
            start_datetime='2026-01-01T10:00:00Z',
            end_datetime='2026-01-01T11:00:00Z',
        )

    def _create(self, trigger_type):
        resp = self.client.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/',
            {
                'name': 'Trigger probe',
                'event': str(self.event.id),
                'trigger_type': trigger_type,
            },
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        return WhatsAppCampaign.objects.get(id=resp.data['id'])

    def _switch(self, campaign, trigger_type):
        resp = self.client.patch(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/',
            {'trigger_type': trigger_type},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        campaign.refresh_from_db()
        return campaign

    def _templates(self, campaign):
        return list(
            campaign.steps.order_by('step_order').values_list('template_type', flat=True)
        )

    def test_a_form_campaign_opens_with_three_steps(self):
        campaign = self._create('form_submitted')
        self.assertEqual(
            self._templates(campaign),
            ['registration_confirmation', 'pre_event_reminder', 'post_event_thank_you'],
        )

    def test_an_rsvp_campaign_opens_with_the_invitation_first(self):
        campaign = self._create('rsvp_accepted')
        self.assertEqual(
            self._templates(campaign),
            [
                'event_invitation',
                'registration_confirmation',
                'pre_event_reminder',
                'post_event_thank_you',
            ],
        )

    def test_switching_to_rsvp_adds_the_invitation(self):
        campaign = self._switch(self._create('form_submitted'), 'rsvp_accepted')
        self.assertEqual(self._templates(campaign)[0], 'event_invitation')
        self.assertEqual(campaign.steps.count(), 4)

    def test_switching_back_to_a_form_trigger_drops_the_invitation(self):
        campaign = self._create('form_submitted')
        campaign = self._switch(campaign, 'rsvp_accepted')
        campaign = self._switch(campaign, 'form_submitted')

        self.assertEqual(
            self._templates(campaign),
            ['registration_confirmation', 'pre_event_reminder', 'post_event_thank_you'],
        )

    def test_step_order_closes_up_after_the_invitation_goes(self):
        # Leaving a gap at 1 would misnumber every enrollment's current step.
        campaign = self._switch(self._create('rsvp_accepted'), 'form_submitted')
        self.assertEqual(
            list(campaign.steps.order_by('step_order').values_list('step_order', flat=True)),
            [1, 2, 3],
        )

    def test_the_rsvp_wait_gate_is_cleared_with_the_invitation(self):
        # wait_for_condition='rsvp_accepted' only means something behind an
        # invitation; left set, the step waits for a reply that never comes.
        campaign = self._switch(self._create('rsvp_accepted'), 'form_submitted')
        self.assertEqual(
            list(campaign.steps.values_list('wait_for_condition', flat=True)),
            [None, None, None],
        )

    def test_switching_is_idempotent(self):
        campaign = self._create('rsvp_accepted')
        campaign = self._switch(campaign, 'form_submitted')
        campaign = self._switch(campaign, 'form_submitted')
        self.assertEqual(campaign.steps.count(), 3)


class StepDelayAnchorTest(TestCase):
    """The anchor belongs to the template, not the person editing the step.

    The builder used to offer it as a dropdown, whose only real use was setting
    a reminder to count from the previous message — so it arrived after the
    event it was reminding people about.
    """

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='anchor@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Anchor WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        self.client.force_authenticate(user=self.user)
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Anchor Event',
            start_datetime='2026-01-01T10:00:00Z',
            end_datetime='2026-01-01T11:00:00Z',
        )

    def _campaign(self, trigger_type='form_submitted'):
        resp = self.client.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/',
            {
                'name': 'Anchors',
                'event': str(self.event.id),
                'trigger_type': trigger_type,
            },
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        return WhatsAppCampaign.objects.get(id=resp.data['id'])

    def _anchors(self, campaign):
        return {
            s.template_type: s.delay_anchor
            for s in campaign.steps.all()
        }

    def test_each_template_is_created_with_its_own_anchor(self):
        anchors = self._anchors(self._campaign())
        self.assertEqual(anchors['registration_confirmation'], 'previous_step')
        self.assertEqual(anchors['pre_event_reminder'], 'before_event_start')
        self.assertEqual(anchors['post_event_thank_you'], 'after_event_end')

    def test_the_invitation_follows_the_trigger(self):
        anchors = self._anchors(self._campaign('rsvp_accepted'))
        self.assertEqual(anchors['event_invitation'], 'previous_step')

    def test_editing_a_delay_leaves_the_anchor_alone(self):
        campaign = self._campaign()
        step = campaign.steps.get(template_type='post_event_thank_you')

        resp = self.client.patch(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/steps/{step.id}/',
            {'delay_hours': 6},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

        step.refresh_from_db()
        self.assertEqual(step.delay_hours, 6)
        self.assertEqual(step.delay_anchor, 'after_event_end')

    def test_a_client_cannot_move_a_reminder_off_the_event(self):
        campaign = self._campaign()
        step = campaign.steps.get(template_type='pre_event_reminder')

        resp = self.client.patch(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/steps/{step.id}/',
            {'delay_anchor': 'previous_step'},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

        step.refresh_from_db()
        self.assertEqual(step.delay_anchor, 'before_event_start')

    def test_saving_repairs_a_step_left_wrong_by_the_old_picker(self):
        campaign = self._campaign()
        step = campaign.steps.get(template_type='post_event_thank_you')
        step.delay_anchor = 'previous_step'
        step.save(update_fields=['delay_anchor'])

        self.client.patch(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/steps/{step.id}/',
            {'delay_hours': 2},
            format='json',
        )

        step.refresh_from_db()
        self.assertEqual(step.delay_anchor, 'after_event_end')
