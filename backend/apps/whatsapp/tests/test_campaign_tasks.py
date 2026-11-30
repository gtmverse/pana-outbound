import datetime
from unittest.mock import patch
from django.test import TestCase
from django.utils import timezone
from apps.workspaces.models import Workspace
from apps.events.models import Event
from apps.leads.models.person import Person
from apps.leads.models.lead import Lead
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignStep,
    WhatsAppCampaignEnrollment,
    CampaignTriggerType,
)
from apps.whatsapp import tasks as tasks_module
from apps.whatsapp.tasks import process_whatsapp_campaign_enrollments


from django.contrib.auth import get_user_model

class WhatsAppCampaignTasksTest(TestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create(email='testuser@example.com', password='password')
        self.workspace = Workspace.objects.create(name='Test Workspace')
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
            event=self.event,
            email='test@example.com',
            first_name='Test',
            last_name='Person',
            phone='+1234567890'
        )

        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name='Test Campaign',
            status='active',
            trigger_type=CampaignTriggerType.FORM_SUBMITTED,
            send_weekdays=[0, 1, 2, 3, 4, 5, 6],
        )

    @patch('apps.whatsapp.tasks.send_pre_event_reminder_task.delay')
    def test_due_enrollment_triggers_task_and_advances(self, mock_delay):
        # Create a campaign with 2 steps
        step1 = WhatsAppCampaignStep.objects.create(
            campaign=self.campaign,
            step_order=1,
            template_type='pre_event_reminder',
        )
        step2 = WhatsAppCampaignStep.objects.create(
            campaign=self.campaign,
            step_order=2,
            template_type='post_event_thank_you',
            delay_minutes=30
        )

        # Create an enrollment that is due right now
        now = timezone.now()
        enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign,
            lead=self.lead,
            current_step_order=1,
            next_send_at=now - timezone.timedelta(minutes=1),
            status='active'
        )

        # Run task
        process_whatsapp_campaign_enrollments()

        # Verify task was dispatched
        self.assertTrue(mock_delay.called)
        
        # Verify enrollment was advanced
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_order, 2)
        self.assertEqual(enrollment.status, 'active')
        self.assertIsNotNone(enrollment.next_send_at)
        
        # next_send_at should be ~30 mins from now
        time_diff = (enrollment.next_send_at - now).total_seconds() / 60
        self.assertTrue(29 < time_diff < 31)

    @patch('apps.whatsapp.tasks.send_post_event_thankyou_task.delay')
    def test_enrollment_reaching_last_step_gets_completed(self, mock_delay):
        # Create a campaign with 1 step
        step1 = WhatsAppCampaignStep.objects.create(
            campaign=self.campaign,
            step_order=1,
            template_type='post_event_thank_you',
        )

        enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign,
            lead=self.lead,
            current_step_order=1,
            next_send_at=timezone.now() - timezone.timedelta(minutes=1),
            status='active'
        )

        process_whatsapp_campaign_enrollments()

        # Verify task was dispatched
        self.assertTrue(mock_delay.called)
        
        # Verify enrollment is marked completed
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, 'completed')
        
    @patch('apps.whatsapp.tasks.send_registration_confirmation_task.delay')
    def test_a_confirmation_is_sent_whatever_the_hour(self, mock_delay):
        """No send window any more, so nothing is parked for the morning.

        The confirmation carries the QR pass for a registration that just
        happened. Holding it until Monday 9am — which a Mon-Fri 9-5 window did —
        is worse than sending it at 11pm, and the two event-anchored templates
        never honoured a window in the first place.
        """
        now = timezone.now()
        # Values a campaign built before the window was removed still carries.
        self.campaign.send_window_start = (now + timezone.timedelta(hours=2)).time()
        self.campaign.send_window_end = (now + timezone.timedelta(hours=4)).time()
        self.campaign.save()

        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign,
            step_order=1,
            template_type='registration_confirmation',
        )

        enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign,
            lead=self.lead,
            current_step_order=1,
            next_send_at=now,
            status='active',
        )

        process_whatsapp_campaign_enrollments()

        self.assertTrue(mock_delay.called)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, 'completed')
        self.assertIsNotNone(enrollment.last_sent_at)

    @patch('apps.whatsapp.tasks.send_pre_event_reminder_task.delay')
    def test_send_window_does_not_delay_an_event_anchored_step(self, mock_delay):
        """A reminder tied to the event ignores the window.

        The window is for marketing sent relative to the previous message. A
        step anchored to the event has a deadline of its own: a Sunday event's
        "1 day before" reminder falls on a Saturday, and a Mon-Fri window used to
        push it to the Monday *after* the event, so the reminder landed once the
        event was over.
        """
        now = timezone.now()
        self.campaign.send_window_start = (now + timezone.timedelta(hours=2)).time()
        self.campaign.send_window_end = (now + timezone.timedelta(hours=4)).time()
        self.campaign.save()

        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign,
            step_order=1,
            template_type='pre_event_reminder',
            delay_anchor='before_event_start',
            delay_days=1,
        )

        enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign,
            lead=self.lead,
            current_step_order=1,
            next_send_at=now,
            status='active',
        )

        process_whatsapp_campaign_enrollments()

        # Sent now, despite being outside the window, and not parked for later.
        self.assertTrue(mock_delay.called)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, 'completed')
        self.assertIsNotNone(enrollment.last_sent_at)

    def test_enroll_existing_leads_backfill(self):
        # Create an event and lead
        from apps.events.models.event import Event
        event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Backfill Event',
            start_datetime=timezone.now() + timezone.timedelta(days=1),
            end_datetime=timezone.now() + timezone.timedelta(days=1, hours=2),
            status='active'
        )
        lead1 = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(full_name="Lead 1", primary_phone='+12345678901'),
            event=event,
            first_name='Lead 1',
            phone='+12345678901',
            whatsapp_phone='+12345678901',
            status='qualified'
        )
        lead2 = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(full_name="Lead 2", primary_phone='+12345678902'),
            event=event,
            first_name='Lead 2',
            phone='+12345678902',
            whatsapp_phone='+12345678902',
            status='qualified'
        )
        
        # Create a lead without phone, should be ignored
        Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(full_name="No Phone", primary_email='nophone@example.com'),
            event=event,
            first_name='No Phone Lead',
            email='nophone@example.com',
            status='qualified'
        )

        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=event,
            name='Backfill Campaign',
            status='active',
            trigger_type=CampaignTriggerType.EVENT_SCHEDULED,
            trigger_conditions={'event_id': str(event.id)},
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign,
            step_order=1,
            template_type='pre_event_reminder',
            delay_minutes=30
        )

        # Manually enroll lead 1 to test deduplication
        WhatsAppCampaignEnrollment.objects.create(
            campaign=campaign,
            lead=lead1,
            current_step_order=1,
            next_send_at=timezone.now()
        )

        # Run backfill task
        from apps.whatsapp.tasks import enroll_existing_leads_in_campaign
        result = enroll_existing_leads_in_campaign(campaign.id)

        self.assertIn('Backfilled 1 leads', result)
        self.assertEqual(WhatsAppCampaignEnrollment.objects.filter(campaign=campaign).count(), 2)
        
        # Verify lead 2 was enrolled
        enrollment2 = WhatsAppCampaignEnrollment.objects.get(campaign=campaign, lead=lead2)
        self.assertEqual(enrollment2.current_step_order, 1)

    def test_enroll_existing_leads_backfill_creates_missing_invitation(self):
        # Regression test: send_event_invitation_task only looks up an
        # EventInvitation by (event_id, phone) — it never creates one.
        # The event_scheduled backfill must create it when step 1 is
        # event_invitation, or that step silently sends nothing.
        from apps.events.models.event import Event
        from apps.events.models.invitation import EventInvitation

        event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Invitation Backfill Event',
            start_datetime=timezone.now() + timezone.timedelta(days=1),
            end_datetime=timezone.now() + timezone.timedelta(days=1, hours=2),
            status='active'
        )
        lead = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(full_name="Invite Lead", primary_phone='+12345678903'),
            event=event,
            first_name='Invite',
            last_name='Lead',
            phone='+12345678903',
            whatsapp_phone='+12345678903',
            status='qualified'
        )

        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=event,
            name='Invitation Backfill Campaign',
            status='active',
            trigger_type=CampaignTriggerType.EVENT_SCHEDULED,
            trigger_conditions={'event_id': str(event.id)},
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign,
            step_order=1,
            template_type='event_invitation',
        )

        from apps.whatsapp.utils import format_phone_for_whatsapp, phone_match_variants

        self.assertFalse(
            EventInvitation.objects.filter(
                event=event, phone__in=phone_match_variants(lead.phone)
            ).exists()
        )

        from apps.whatsapp.tasks import enroll_existing_leads_in_campaign
        enroll_existing_leads_in_campaign(campaign.id)

        # Stored normalized — see the matching assertion in test_campaign_enrollment.
        invitation = EventInvitation.objects.filter(
            event=event, phone__in=phone_match_variants(lead.phone)
        ).first()
        self.assertIsNotNone(invitation)
        self.assertEqual(invitation.status, 'invited')
        self.assertEqual(invitation.phone, format_phone_for_whatsapp(lead.phone))

    def test_stale_waiting_enrollment_is_flagged_not_touched(self):
        # Meta's webhook delivery is push-only — a lost rsvp_accepted webhook
        # leaves an enrollment stuck in waiting_for_condition forever. This
        # should be logged as a warning (for a human to check), and the
        # enrollment itself must be left untouched (no auto-recovery exists).
        step1 = WhatsAppCampaignStep.objects.create(
            campaign=self.campaign,
            step_order=1,
            template_type='event_invitation',
        )
        step2 = WhatsAppCampaignStep.objects.create(
            campaign=self.campaign,
            step_order=2,
            template_type='registration_confirmation',
            wait_for_condition='rsvp_accepted',
        )

        stale_since = timezone.now() - timezone.timedelta(hours=8)
        enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign,
            lead=self.lead,
            current_step_order=2,
            status='waiting_for_condition',
            next_send_at=None,
            last_sent_at=stale_since,
        )

        with self.assertLogs('apps.whatsapp.tasks', level='WARNING') as cm:
            result = process_whatsapp_campaign_enrollments()

        self.assertIn('stale_waiting 1', result)
        self.assertTrue(
            any(str(enrollment.id) in message for message in cm.output)
        )

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, 'waiting_for_condition')
        self.assertEqual(enrollment.last_sent_at, stale_since)

    def test_recently_waiting_enrollment_is_not_flagged(self):
        step1 = WhatsAppCampaignStep.objects.create(
            campaign=self.campaign,
            step_order=1,
            template_type='event_invitation',
        )
        step2 = WhatsAppCampaignStep.objects.create(
            campaign=self.campaign,
            step_order=2,
            template_type='registration_confirmation',
            wait_for_condition='rsvp_accepted',
        )

        WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign,
            lead=self.lead,
            current_step_order=2,
            status='waiting_for_condition',
            next_send_at=None,
            last_sent_at=timezone.now() - timezone.timedelta(hours=1),
        )

        result = process_whatsapp_campaign_enrollments()
        self.assertIn('stale_waiting 0', result)


    # Pausing a campaign used to leave its in-flight enrollments sending, and
    # anyone added to a draft campaign started receiving messages without it
    # ever being activated — the scheduler only checked the enrollment status.

    def _due_enrollment(self):
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='registration_confirmation', delay_minutes=0,
        )
        return WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign,
            lead=self.lead,
            current_step_order=1,
            next_send_at=timezone.now() - timezone.timedelta(minutes=1),
            status='active',
        )

    @patch('apps.whatsapp.tasks.send_registration_confirmation_task.delay')
    def test_paused_campaign_does_not_send(self, mock_delay):
        self._due_enrollment()
        self.campaign.status = 'paused'
        self.campaign.save(update_fields=['status'])

        process_whatsapp_campaign_enrollments()
        self.assertFalse(mock_delay.called)

    @patch('apps.whatsapp.tasks.send_registration_confirmation_task.delay')
    def test_draft_campaign_does_not_send(self, mock_delay):
        self._due_enrollment()
        self.campaign.status = 'draft'
        self.campaign.save(update_fields=['status'])

        process_whatsapp_campaign_enrollments()
        self.assertFalse(mock_delay.called)

    @patch('apps.whatsapp.tasks.send_registration_confirmation_task.delay')
    def test_resuming_the_campaign_lets_it_send_again(self, mock_delay):
        enrollment = self._due_enrollment()
        self.campaign.status = 'paused'
        self.campaign.save(update_fields=['status'])
        process_whatsapp_campaign_enrollments()
        self.assertFalse(mock_delay.called)

        self.campaign.status = 'active'
        self.campaign.save(update_fields=['status'])
        process_whatsapp_campaign_enrollments()
        self.assertTrue(mock_delay.called)

        enrollment.refresh_from_db()
        self.assertIsNotNone(enrollment.last_sent_at)


class SendCapTest(TestCase):
    """A campaign with hundreds of due enrolments used to dispatch all of them in
    a single tick, which is what trips Meta's quality throttle."""

    def setUp(self):
        from apps.leads.models import Person

        self.user = get_user_model().objects.create_user(
            email='cap@example.com', password='x')
        self.workspace = Workspace.objects.create(name='Cap WS')
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Cap Event',
            start_datetime=timezone.now() + timezone.timedelta(days=2),
            end_datetime=timezone.now() + timezone.timedelta(days=2, hours=2),
            status='active',
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Cap Campaign',
            status='active', trigger_type=CampaignTriggerType.FORM_SUBMITTED,
            send_window_start='00:00', send_window_end='23:59',
            send_weekdays=[0, 1, 2, 3, 4, 5, 6],
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='registration_confirmation', delay_minutes=0,
        )

        due = timezone.now() - timezone.timedelta(minutes=1)
        for i in range(tasks_module.MAX_SENDS_PER_TICK + 5):
            phone = '9199000%05d' % i
            lead = Lead.objects.create(
                workspace=self.workspace, event=self.event, phone=phone,
                whatsapp_phone=phone,
                first_name='Cap%d' % i, status='new', source='form',
                person=Person.objects.create(full_name='Cap%d' % i, primary_phone=phone),
            )
            WhatsAppCampaignEnrollment.objects.create(
                campaign=self.campaign, lead=lead, current_step_order=1,
                next_send_at=due, status='active',
            )

    @patch('apps.whatsapp.tasks.send_registration_confirmation_task.delay')
    def test_one_tick_never_exceeds_the_cap(self, mock_delay):
        result = process_whatsapp_campaign_enrollments()
        self.assertEqual(mock_delay.call_count, tasks_module.MAX_SENDS_PER_TICK)
        self.assertIn('deferred 5', result)

    @patch('apps.whatsapp.tasks.send_registration_confirmation_task.delay')
    def test_deferred_enrollments_are_still_due_next_tick(self, mock_delay):
        process_whatsapp_campaign_enrollments()
        mock_delay.reset_mock()
        # Nothing was rescheduled away — the leftovers go out on the next pass.
        process_whatsapp_campaign_enrollments()
        self.assertEqual(mock_delay.call_count, 5)


class StepDelayAnchorTest(TestCase):
    """delay_anchor was ignored entirely — every delay counted forward from the
    previous step, so '1 day before event start' fired the day after enrollment
    instead of the day before the event."""

    class _Step:
        def __init__(self, days=0, hours=0, minutes=0, anchor='previous_step'):
            self.delay_days = days
            self.delay_hours = hours
            self.delay_minutes = minutes
            self.delay_anchor = anchor

    class _Event:
        def __init__(self, start=None, end=None):
            self.start_datetime = start
            self.end_datetime = end

    def setUp(self):
        self.now = timezone.now()
        self.start = self.now + timezone.timedelta(days=9)
        self.event = self._Event(self.start, self.start + timezone.timedelta(hours=8))

    def test_before_event_start_anchors_to_the_event(self):
        from apps.whatsapp.utils import compute_step_send_time
        sent_at = compute_step_send_time(
            self._Step(days=1, anchor='before_event_start'), self.now, self.event
        )
        self.assertEqual(sent_at, self.start - timezone.timedelta(days=1))

    def test_after_event_end_anchors_to_the_event(self):
        from apps.whatsapp.utils import compute_step_send_time
        sent_at = compute_step_send_time(
            self._Step(hours=2, anchor='after_event_end'), self.now, self.event
        )
        self.assertEqual(sent_at, self.event.end_datetime + timezone.timedelta(hours=2))

    def test_previous_step_counts_from_now(self):
        from apps.whatsapp.utils import compute_step_send_time
        sent_at = compute_step_send_time(
            self._Step(days=1, anchor='previous_step'), self.now, self.event
        )
        self.assertEqual(sent_at, self.now + timezone.timedelta(days=1))

    def test_undated_event_falls_back_to_previous_step(self):
        from apps.whatsapp.utils import compute_step_send_time
        sent_at = compute_step_send_time(
            self._Step(days=1, anchor='before_event_start'), self.now, self._Event()
        )
        self.assertEqual(sent_at, self.now + timezone.timedelta(days=1))

    def test_anchor_already_past_never_schedules_backwards(self):
        from apps.whatsapp.utils import compute_step_send_time
        yesterday = self.now - timezone.timedelta(days=1)
        sent_at = compute_step_send_time(
            self._Step(days=1, anchor='before_event_start'),
            self.now,
            self._Event(yesterday, yesterday),
        )
        self.assertEqual(sent_at, self.now)

