"""
Lead assignment and follow-up-scheduled notifications (push, in-app, email),
and which plans get them (Pana Outbound: all; Pana Olai: Team and up).
"""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.notifications.models import Notification, NotificationPreference
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


def run_notification_events_inline(testcase):
    """
    Process notification events synchronously, whatever the Celery config (an
    earlier test in a long run can leave eager mode off), and skip webhooks.
    """
    from apps.notifications import tasks as notification_tasks

    patches = [
        patch.object(
            notification_tasks.process_notification_event,
            'delay',
            side_effect=lambda event_id: notification_tasks.process_notification_event.apply(
                args=[event_id], throw=True,
            ),
        ),
        patch('apps.developers.tasks.dispatch_workspace_webhooks.delay'),
    ]
    for p in patches:
        p.start()
        testcase.addCleanup(p.stop)


@override_settings(CELERY_TASK_ALWAYS_EAGER=True, FRONTEND_URL='https://events.test', INDIVIDUAL_FRONTEND_URL='https://olai.test')
class LeadNotificationTestBase(TestCase):
    plan_tier = 'team_professional'
    segment = 'team'

    def setUp(self):
        self.admin = User.objects.create_user(email='admin@example.com', password='x', name='Admin User')
        self.rep = User.objects.create_user(email='rep@example.com', password='x', name='Sales Rep')
        self.other_rep = User.objects.create_user(email='rep2@example.com', password='x', name='Second Rep')
        self.workspace = Workspace.objects.create(
            name='Notify WS', plan_tier=self.plan_tier, metadata={'plan_segment': self.segment},
        )
        for user, role in ((self.admin, 'admin'), (self.rep, 'sales_rep'), (self.other_rep, 'sales_rep')):
            WorkspaceMembership.objects.create(workspace=self.workspace, user=user, role=role, is_active=True)
        # The reps ticked Settings → Notifications → Leads: Email and App.
        for user in (self.rep, self.other_rep):
            NotificationPreference.objects.create(
                user=user, workspace=self.workspace, category='lead', in_app_enabled=True, email_enabled=True,
            )
        self.event = Event.objects.create(
            workspace=self.workspace, name='Summit', owner=self.admin, start_date='2026-12-01',
        )
        person = Person.objects.create(primary_email='taylor@example.com', full_name='Taylor Lead')
        self.lead = Lead.objects.create(
            workspace=self.workspace, person=person, event=self.event,
            first_name='Taylor', last_name='Lead', display_name='Taylor Lead',
            email='taylor@example.com', company='Acme', captured_by=self.admin, source='manual',
        )
        self.client = APIClient()
        self.url = f'/api/v1/{self.workspace.id}/leads/{self.lead.id}/'

        self._patches = [
            patch('apps.notifications.services._push_ws'),
            patch('apps.notifications.push.push_notification'),
            patch('apps.notifications.services.queue_custom_notification_email'),
        ]
        _, self.push, self.email = [p.start() for p in self._patches]
        for p in self._patches:
            self.addCleanup(p.stop)
        run_notification_events_inline(self)

    def _patch(self, user, data):
        self.client.force_authenticate(user=user)
        resp = self.client.patch(self.url, data, format='json')
        self.assertEqual(resp.status_code, 200, resp.data)
        self.lead.refresh_from_db()
        return resp

    def _assign(self, user, actor=None):
        return self._patch(actor or self.admin, {'assigned_to_id': str(user.id)})

    def _notes(self, user, verb):
        return list(Notification.objects.filter(recipient=user, verb=verb).order_by('created_at'))


class LeadAssignedNotificationTests(LeadNotificationTestBase):
    def test_assignment_sends_push_in_app_and_email(self):
        self._assign(self.rep)

        [note] = self._notes(self.rep, 'assigned_to_you')
        self.assertEqual(note.title, 'New lead assigned to you: Taylor Lead')
        self.assertEqual(note.description, 'Taylor Lead from Summit was assigned to you by Admin User.')
        self.assertEqual(note.target_url, f'/events/{self.workspace.id}/leads/{self.lead.slug or self.lead.id}')

        self.push.assert_called_once()
        self.assertEqual(self.push.call_args.kwargs['title'], 'New lead assigned to you: Taylor Lead')
        self.assertEqual(self.push.call_args.kwargs['body'], 'Taylor Lead from Summit was assigned to you.')

        self.email.assert_called_once()
        email = self.email.call_args.kwargs
        self.assertEqual(email['recipient_id'], str(self.rep.id))
        self.assertEqual(email['template_id'], 'lead_notification')
        self.assertEqual(email['subject'], "Alert 👋 New lead assigned to you: Taylor Lead. What's next?")
        props = email['props']
        self.assertEqual(
            props['intro'], 'You’ve been assigned a new lead in your workspace Notify WS on Pana Outbound.',
        )
        self.assertEqual(
            [(d['label'], d['value']) for d in props['details']],
            [('Lead Name', 'Taylor Lead'), ('Event', 'Summit'), ('Assigned by', 'Admin User')],
        )
        self.assertEqual(props['paragraphs'], [
            'Want to make sure you follow up with Taylor Lead on time?',
            'You can set follow-up reminders on Pana Outbound for you or your teammates, '
            'and get timely alerts whenever the next conversation is due.',
        ])
        self.assertEqual(props['primary_label'], 'View lead')
        self.assertEqual(props['closing'], '')
        self.assertEqual(props['sign_off'], 'Team Pana Outbound')
        self.assertTrue(email['props']['primary_url'].startswith('https://events.test/events/'))
        self.assertEqual(email['props']['secondary_label'], 'Set a follow-up reminder')
        self.assertTrue(email['props']['secondary_url'].endswith('?focus=follow-up'))

    def _set_lead_prefs(self, *, app, email, user=None):
        NotificationPreference.objects.filter(user=user or self.rep, category='lead').update(
            in_app_enabled=app, email_enabled=email,
        )

    def test_email_unticked_sends_no_email(self):
        self._set_lead_prefs(app=True, email=False)
        self._assign(self.rep)
        self.email.assert_not_called()
        self.assertEqual(len(self._notes(self.rep, 'assigned_to_you')), 1)
        self.push.assert_called_once()

    def test_app_unticked_sends_no_in_app_or_push_but_emails(self):
        self._set_lead_prefs(app=False, email=True)
        self._assign(self.rep)
        self.assertEqual(self._notes(self.rep, 'assigned_to_you'), [])
        self.push.assert_not_called()
        self.email.assert_called_once()

    def test_both_unticked_sends_nothing(self):
        self._set_lead_prefs(app=False, email=False)
        self._assign(self.rep)
        self.assertEqual(self._notes(self.rep, 'assigned_to_you'), [])
        self.push.assert_not_called()
        self.email.assert_not_called()

    def test_user_who_never_opened_settings_gets_app_but_no_email(self):
        # No saved choices: App on, Email off (the settings page shows the same).
        NotificationPreference.objects.filter(user=self.rep).delete()
        self._assign(self.rep)
        self.assertEqual(len(self._notes(self.rep, 'assigned_to_you')), 1)
        self.email.assert_not_called()

    def test_choices_are_per_workspace(self):
        other = Workspace.objects.create(name='Other WS', plan_tier='team_professional', metadata={'plan_segment': 'team'})
        NotificationPreference.objects.create(
            user=self.rep, workspace=other, category='lead', in_app_enabled=False, email_enabled=False,
        )
        self._assign(self.rep)
        self.email.assert_called_once()  # this workspace's choice (ticked) applies

    def test_assigning_to_yourself_sends_nothing(self):
        self._assign(self.rep, actor=self.rep)
        self.assertEqual(self._notes(self.rep, 'assigned_to_you'), [])
        self.email.assert_not_called()

    def test_reassigning_back_notifies_again(self):
        self._assign(self.rep)
        self._assign(self.other_rep)
        self._assign(self.rep)
        self.assertEqual(len(self._notes(self.rep, 'assigned_to_you')), 2)
        self.assertEqual(len(self._notes(self.other_rep, 'assigned_to_you')), 1)

    def test_saving_the_same_assignee_does_not_repeat(self):
        self._assign(self.rep)
        self._assign(self.rep)
        self.assertEqual(len(self._notes(self.rep, 'assigned_to_you')), 1)
        self.assertEqual(self.email.call_count, 1)

    def test_lead_without_event_drops_the_event_wording(self):
        self.lead.event = None
        self.lead.event_name = ''
        self.lead.save(update_fields=['event', 'event_name'])
        self._assign(self.rep)
        [note] = self._notes(self.rep, 'assigned_to_you')
        self.assertEqual(note.description, 'Taylor Lead was assigned to you by Admin User.')


class FollowUpScheduledNotificationTests(LeadNotificationTestBase):
    FOLLOW_UP = {
        'next_follow_up_date': '2026-11-30T14:30:00',
        'follow_up_has_time': True,
        'follow_up_timezone': 'Asia/Kolkata',
        'next_action': 'call',
        'detailed_next_action': 'Walk through pricing',
    }

    def setUp(self):
        super().setUp()
        Lead.objects.filter(pk=self.lead.pk).update(assigned_to=self.rep)
        self.lead.refresh_from_db()

    def test_scheduled_by_someone_else_notifies_assignee_on_every_channel(self):
        self._patch(self.admin, self.FOLLOW_UP)

        [note] = self._notes(self.rep, 'follow_up_scheduled')
        when = 'Nov 30, 2026 at 2:30 PM IST'
        self.assertEqual(note.title, 'New follow-up scheduled: Taylor Lead')
        self.assertEqual(
            note.description,
            f'Admin User scheduled a follow-up for you with Taylor Lead from Summit for {when}.',
        )
        # Plain lead path (also sent to phones); the web app adds the follow-up focus.
        self.assertEqual(note.target_url, f'/events/{self.workspace.id}/leads/{self.lead.slug or self.lead.id}')
        self.assertEqual(self.push.call_args.kwargs['title'], 'New follow-up scheduled: Taylor Lead')
        self.assertEqual(
            self.push.call_args.kwargs['body'],
            f'Admin User scheduled a follow-up with Taylor Lead for {when}.',
        )
        self.email.assert_called_once()
        email = self.email.call_args.kwargs
        self.assertEqual(email['subject'], f'Alert 👋 Follow-up scheduled with Taylor Lead for {when}')
        props = email['props']
        self.assertEqual(
            props['intro'],
            'A follow-up has been scheduled for a lead assigned to you in your workspace '
            'Notify WS on Pana Outbound by Admin User.',
        )
        self.assertEqual(
            [(d['label'], d['value']) for d in props['details']],
            [
                ('Lead Name', 'Taylor Lead'),
                ('Event', 'Summit'),
                ('Follow-up Date', when),
                ('Next steps for this lead', 'Call — Walk through pricing'),
            ],
        )
        self.assertEqual(props['paragraphs'], [
            'Did you know? You can set up all your follow-up sequences from within your '
            'Pana Outbound workspace, so you never lose track of a lead again.',
        ])
        self.assertEqual(props['primary_label'], 'View lead')
        self.assertEqual(props['secondary_label'], 'Build a follow-up sequence')
        self.assertTrue(props['secondary_url'].endswith('/email-campaigns?tab=sequences'))
        self.assertEqual(props['closing'], 'Go get this one!')
        self.assertEqual(props['sign_off'], 'Team Pana Outbound')

        self.assertTrue(self.lead.follow_up_has_time)
        self.assertEqual(self.lead.follow_up_timezone, 'Asia/Kolkata')
        self.assertIsNotNone(self.lead.follow_up_scheduled_at)

    def test_scheduled_by_someone_else_respects_unticked_email(self):
        NotificationPreference.objects.filter(user=self.rep, category='lead').update(email_enabled=False)
        self._patch(self.admin, self.FOLLOW_UP)
        self.assertEqual(len(self._notes(self.rep, 'follow_up_scheduled')), 1)
        self.email.assert_not_called()

    def test_scheduled_by_the_assignee_sends_push_and_in_app_but_no_email(self):
        self._patch(self.rep, self.FOLLOW_UP)

        [note] = self._notes(self.rep, 'follow_up_scheduled')
        self.assertEqual(note.title, 'Follow-up scheduled: Taylor Lead')
        self.assertEqual(
            note.description,
            'You scheduled a follow-up with Taylor Lead from Summit for Nov 30, 2026 at 2:30 PM IST.',
        )
        self.assertEqual(
            self.push.call_args.kwargs['body'],
            'You scheduled a follow-up with Taylor Lead for Nov 30, 2026 at 2:30 PM IST.',
        )
        self.email.assert_not_called()

    def test_date_only_follow_up(self):
        # Mobile and older clients send a date with no time flag.
        self._patch(self.admin, {'next_follow_up_date': '2026-11-30T09:00:00'})
        self.assertFalse(self.lead.follow_up_has_time)
        [note] = self._notes(self.rep, 'follow_up_scheduled')
        self.assertIn('for Nov 30, 2026.', note.description)

    def test_resaving_the_same_follow_up_does_not_notify_again(self):
        self._patch(self.admin, self.FOLLOW_UP)
        stamped = self.lead.follow_up_scheduled_at
        self._patch(self.admin, {**self.FOLLOW_UP, 'notes': 'unrelated edit'})
        self.assertEqual(len(self._notes(self.rep, 'follow_up_scheduled')), 1)
        self.assertEqual(self.lead.follow_up_scheduled_at, stamped)

    def test_moving_the_follow_up_notifies_again(self):
        self._patch(self.admin, self.FOLLOW_UP)
        self._patch(self.admin, {**self.FOLLOW_UP, 'next_follow_up_date': '2026-12-02T10:00:00'})
        notes = self._notes(self.rep, 'follow_up_scheduled')
        self.assertEqual(len(notes), 2)
        self.assertIn('Dec 2, 2026 at 10:00 AM IST', notes[-1].description)

    def test_adding_a_time_counts_as_rescheduling(self):
        self._patch(self.admin, {'next_follow_up_date': '2026-11-30T09:00:00'})
        self._patch(self.admin, {
            'next_follow_up_date': '2026-11-30T09:00:00', 'follow_up_has_time': True,
            'follow_up_timezone': 'Asia/Kolkata',
        })
        self.assertEqual(len(self._notes(self.rep, 'follow_up_scheduled')), 2)

    def test_unassigned_lead_gets_no_notification_but_is_stamped(self):
        Lead.objects.filter(pk=self.lead.pk).update(assigned_to=None)
        self._patch(self.admin, self.FOLLOW_UP)
        self.assertEqual(Notification.objects.filter(verb='follow_up_scheduled').count(), 0)
        self.assertIsNotNone(self.lead.follow_up_scheduled_at)

    def test_clearing_the_follow_up_resets_time_and_zone(self):
        self._patch(self.admin, self.FOLLOW_UP)
        # A next action without a date makes the app pick tomorrow, so clear both.
        self._patch(self.admin, {'next_follow_up_date': None, 'next_action': '', 'detailed_next_action': ''})
        self.assertIsNone(self.lead.next_follow_up_date)
        self.assertFalse(self.lead.follow_up_has_time)
        self.assertEqual(self.lead.follow_up_timezone, '')

    def test_unknown_timezone_is_dropped(self):
        self._patch(self.admin, {**self.FOLLOW_UP, 'follow_up_timezone': 'Mars/Olympus'})
        self.assertEqual(self.lead.follow_up_timezone, '')

    def test_assignment_and_follow_up_in_one_save_are_separate_notifications(self):
        Lead.objects.filter(pk=self.lead.pk).update(assigned_to=None)
        self._patch(self.admin, {**self.FOLLOW_UP, 'assigned_to_id': str(self.rep.id)})
        self.assertEqual(len(self._notes(self.rep, 'assigned_to_you')), 1)
        self.assertEqual(len(self._notes(self.rep, 'follow_up_scheduled')), 1)

    def test_create_with_follow_up_and_assignee(self):
        self.client.force_authenticate(user=self.admin)
        resp = self.client.post(
            f'/api/v1/{self.workspace.id}/leads/',
            {
                'first_name': 'New', 'last_name': 'Person', 'company': 'Globex',
                'email': 'new@example.com', 'assigned_to_id': str(self.rep.id),
                **self.FOLLOW_UP,
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 201, resp.data)
        self.assertEqual(len(self._notes(self.rep, 'assigned_to_you')), 1)
        self.assertEqual(len(self._notes(self.rep, 'follow_up_scheduled')), 1)


class MissingContactDetailsTests(LeadNotificationTestBase):
    def test_custom_email_skips_a_user_without_email(self):
        from apps.notifications.email_delivery import deliver_custom_notification_email

        user = User(email='', name='No Mail')
        result = deliver_custom_notification_email(
            recipient=user, workspace=self.workspace, template_id='lead_notification',
            subject='x', props={},
        )
        self.assertEqual(result, {'skipped': True, 'reason': 'no_recipient_email'})

    def test_push_without_registered_devices_is_a_no_op(self):
        from apps.notifications import push

        note = Notification.objects.create(
            workspace=self.workspace, recipient=self.rep, category='lead', verb='x', title='t',
        )
        with patch('apps.notifications.push.ensure_firebase_app') as firebase:
            push._send(note, title='a', body='b')
        firebase.assert_not_called()  # stopped at "no devices", before Firebase


class EventsPlansTests(LeadNotificationTestBase):
    """Pana Outbound: every plan gets the notifications."""

    def test_every_events_plan_notifies(self):
        for tier in ('free', 'team_professional', 'team_business', 'team_growth', 'team_enterprise'):
            with self.subTest(tier=tier):
                Workspace.objects.filter(pk=self.workspace.pk).update(plan_tier=tier)
                Lead.objects.filter(pk=self.lead.pk).update(assigned_to=None)
                Notification.objects.all().delete()
                self._assign(self.rep)
                self.assertEqual(len(self._notes(self.rep, 'assigned_to_you')), 1)


@override_settings(OLAI_FREE_PLAN_ENABLED=True)
class OlaiPlansTests(LeadNotificationTestBase):
    """Pana Olai: Team (and Enterprise) only."""

    segment = 'individual'
    plan_tier = 'olai_team'

    def _assign_on(self, tier):
        Workspace.objects.filter(pk=self.workspace.pk).update(plan_tier=tier)
        Lead.objects.filter(pk=self.lead.pk).update(assigned_to=None)
        Notification.objects.all().delete()
        self.email.reset_mock()
        self.push.reset_mock()
        self._assign(self.rep)
        return len(self._notes(self.rep, 'assigned_to_you'))

    def test_team_and_enterprise_get_notifications(self):
        for tier in ('olai_team', 'olai_enterprise'):
            with self.subTest(tier=tier):
                self.assertEqual(self._assign_on(tier), 1)
                self.email.assert_called_once()
                self.push.assert_called_once()

    def test_other_olai_plans_get_nothing(self):
        for tier in ('free', 'individual_solo', 'olai_pro', 'individual_pro', 'individual_lite'):
            with self.subTest(tier=tier):
                self.assertEqual(self._assign_on(tier), 0)
                self.email.assert_not_called()
                self.push.assert_not_called()

    def test_follow_up_scheduled_is_gated_too(self):
        Workspace.objects.filter(pk=self.workspace.pk).update(plan_tier='olai_pro')
        Lead.objects.filter(pk=self.lead.pk).update(assigned_to=self.rep)
        self._patch(self.admin, FollowUpScheduledNotificationTests.FOLLOW_UP)
        self.assertEqual(self._notes(self.rep, 'follow_up_scheduled'), [])

    def test_plan_override_can_grant_it(self):
        from apps.billing.models import WorkspacePlanOverride

        WorkspacePlanOverride.objects.create(
            workspace=self.workspace, feature_overrides={'lead_notifications': True},
        )
        self.assertEqual(self._assign_on('olai_pro'), 1)

    def test_olai_email_links_open_olai(self):
        self._assign_on('olai_team')
        props = self.email.call_args.kwargs['props']
        self.assertTrue(props['primary_url'].startswith('https://olai.test/events/'))

    def test_other_notifications_are_not_gated(self):
        # Only assignment / follow-up notifications are Team-only in Olai.
        from apps.notifications.services import create_notification

        Workspace.objects.filter(pk=self.workspace.pk).update(plan_tier='olai_pro')
        note = create_notification(
            workspace=self.workspace, recipient=self.rep, category='lead',
            verb='mentioned_you', title='Admin mentioned you',
        )
        self.assertIsNotNone(note)
