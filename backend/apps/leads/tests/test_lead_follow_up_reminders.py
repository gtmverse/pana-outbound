"""Lead follow-up reminders: when they go out, to whom, and with what copy."""

from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase, override_settings

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.leads.services.lead_follow_up_reminders import process_due_lead_follow_up_reminders
from apps.leads.services.lead_follow_up_schedule import (
    due_reminder_kinds,
    follow_up_moment,
    format_follow_up,
    reminder_kinds,
    reminder_send_at,
)
from apps.notifications.handlers.lead import handle_lead_follow_up_reminder
from apps.notifications.models import Notification, NotificationEvent, NotificationPreference
from apps.users.models import IndividualFollowUp
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()
UTC = dt_timezone.utc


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


def wall(y, m, d, h=9, mi=0):
    """A follow-up as stored: the picked wall clock pinned to UTC."""
    return datetime(y, m, d, h, mi, tzinfo=UTC)


@override_settings(PANA_DEFAULT_TIMEZONE='')
class ReminderScheduleRulesTests(SimpleTestCase):
    def _lead(self, **kw):
        defaults = dict(
            next_follow_up_date=wall(2026, 12, 10),
            follow_up_has_time=False,
            follow_up_timezone='',
            follow_up_reminder='',
            assigned_to_id=1,
            follow_up_scheduled_at=datetime(2026, 12, 1, tzinfo=UTC),
        )
        defaults.update(kw)
        return Lead(**defaults)

    def test_wall_clock_is_read_in_the_scheduling_zone(self):
        lead = self._lead(next_follow_up_date=wall(2026, 12, 10, 10, 0), follow_up_timezone='Asia/Kolkata')
        self.assertEqual(follow_up_moment(lead), datetime(2026, 12, 10, 4, 30, tzinfo=UTC))
        self.assertEqual(
            reminder_send_at(lead, '1_day_before'), datetime(2026, 12, 9, 4, 30, tzinfo=UTC)
        )

    def test_event_timezone_is_the_fallback(self):
        event = Event(timezone='America/New_York')
        lead = self._lead(next_follow_up_date=wall(2026, 12, 10, 9, 0), event=event)
        self.assertEqual(follow_up_moment(lead).astimezone(ZoneInfo('America/New_York')).hour, 9)

    @override_settings(PANA_DEFAULT_TIMEZONE='Asia/Kolkata')
    def test_default_timezone_when_nothing_else_is_set(self):
        lead = self._lead(next_follow_up_date=wall(2026, 12, 10, 9, 0))
        self.assertEqual(follow_up_moment(lead), datetime(2026, 12, 10, 3, 30, tzinfo=UTC))

    def test_date_only_follow_up_gets_the_day_before_reminder_only(self):
        self.assertEqual(reminder_kinds(self._lead()), ['1_day_before'])

    def test_follow_up_with_time_also_gets_the_hour_before_reminder(self):
        self.assertEqual(
            reminder_kinds(self._lead(follow_up_has_time=True)), ['1_day_before', '1_hour_before']
        )

    def test_three_days_setting_adds_an_early_reminder_and_none_turns_them_off(self):
        self.assertEqual(
            reminder_kinds(self._lead(follow_up_reminder='3_days_before')),
            ['3_days_before', '1_day_before'],
        )
        self.assertEqual(reminder_kinds(self._lead(follow_up_reminder='none')), [])

    def test_day_before_is_due_inside_its_window_only(self):
        lead = self._lead()  # 2026-12-10 09:00 UTC
        self.assertEqual(due_reminder_kinds(lead, now=wall(2026, 12, 9, 8, 59)), [])
        self.assertEqual(due_reminder_kinds(lead, now=wall(2026, 12, 9, 9, 0)), ['1_day_before'])
        self.assertEqual(due_reminder_kinds(lead, now=wall(2026, 12, 9, 20, 59)), ['1_day_before'])
        # A late scan never says "tomorrow" a few hours before.
        self.assertEqual(due_reminder_kinds(lead, now=wall(2026, 12, 9, 21, 0)), [])

    def test_hour_before_is_due_in_the_last_hour(self):
        lead = self._lead(follow_up_has_time=True, next_follow_up_date=wall(2026, 12, 10, 15, 0))
        self.assertEqual(due_reminder_kinds(lead, now=wall(2026, 12, 10, 13, 59)), [])
        self.assertEqual(due_reminder_kinds(lead, now=wall(2026, 12, 10, 14, 0)), ['1_hour_before'])
        self.assertEqual(due_reminder_kinds(lead, now=wall(2026, 12, 10, 15, 0)), [])

    def test_no_day_before_reminder_when_scheduled_for_today_or_tomorrow(self):
        for scheduled_day in (9, 10):
            with self.subTest(day=scheduled_day):
                lead = self._lead(follow_up_scheduled_at=wall(2026, 12, scheduled_day, 0, 5))
                self.assertEqual(due_reminder_kinds(lead, now=wall(2026, 12, 9, 9, 30)), [])
        # Two days ahead still gets it.
        lead = self._lead(follow_up_scheduled_at=wall(2026, 12, 8, 23, 0))
        self.assertEqual(due_reminder_kinds(lead, now=wall(2026, 12, 9, 9, 30)), ['1_day_before'])

    def test_today_or_tomorrow_uses_the_follow_up_zone(self):
        # 23:30 UTC on Dec 8 is already Dec 9 in India: "tomorrow" there.
        lead = self._lead(
            follow_up_timezone='Asia/Kolkata',
            follow_up_scheduled_at=datetime(2026, 12, 8, 23, 30, tzinfo=UTC),
        )
        self.assertEqual(due_reminder_kinds(lead, now=datetime(2026, 12, 9, 3, 45, tzinfo=UTC)), [])

    def test_reminder_whose_moment_passed_before_scheduling_is_skipped(self):
        lead = self._lead(
            follow_up_has_time=True,
            next_follow_up_date=wall(2026, 12, 10, 15, 0),
            follow_up_scheduled_at=wall(2026, 12, 10, 14, 30),
        )
        self.assertEqual(due_reminder_kinds(lead, now=wall(2026, 12, 10, 14, 40)), [])

    def test_unassigned_lead_has_no_due_reminders(self):
        lead = self._lead(assigned_to_id=None)
        self.assertEqual(due_reminder_kinds(lead, now=wall(2026, 12, 9, 9, 30)), [])

    def test_format(self):
        self.assertEqual(format_follow_up(self._lead()), 'Dec 10, 2026')
        lead = self._lead(
            follow_up_has_time=True, follow_up_timezone='Asia/Kolkata',
            next_follow_up_date=wall(2026, 12, 10, 14, 30),
        )
        self.assertEqual(format_follow_up(lead), 'Dec 10, 2026 at 2:30 PM IST')


@override_settings(CELERY_TASK_ALWAYS_EAGER=True, PANA_DEFAULT_TIMEZONE='')
class ReminderDeliveryTests(TestCase):
    FOLLOW_UP = wall(2026, 12, 10, 15, 0)
    DAY_BEFORE = wall(2026, 12, 9, 15, 5)
    HOUR_BEFORE = wall(2026, 12, 10, 14, 10)

    def setUp(self):
        self.rep = User.objects.create_user(email='rep@example.com', password='x', name='Sales Rep')
        self.rep2 = User.objects.create_user(email='rep2@example.com', password='x', name='Other Rep')
        self.workspace = Workspace.objects.create(
            name='Reminder WS', plan_tier='team_professional', metadata={'plan_segment': 'team'},
        )
        for user in (self.rep, self.rep2):
            WorkspaceMembership.objects.create(workspace=self.workspace, user=user, role='sales_rep', is_active=True)
            # Ticked Settings → Notifications → Leads: Email and App.
            NotificationPreference.objects.create(
                user=user, workspace=self.workspace, category='lead', in_app_enabled=True, email_enabled=True,
            )
        self.event = Event.objects.create(workspace=self.workspace, name='Summit', owner=self.rep, start_date='2026-12-01')
        self.person = Person.objects.create(primary_email='taylor@example.com', full_name='Taylor Lead')

        self._patches = [
            patch('apps.notifications.services._push_ws'),
            patch('apps.notifications.push.push_notification'),
            patch('apps.notifications.services.queue_custom_notification_email'),
        ]
        _, self.push, self.email = [p.start() for p in self._patches]
        for p in self._patches:
            self.addCleanup(p.stop)
        run_notification_events_inline(self)

    def _lead(self, workspace=None, **kw):
        defaults = dict(
            workspace=workspace or self.workspace, person=self.person, event=self.event,
            first_name='Taylor', last_name='Lead', display_name='Taylor Lead', email='taylor@example.com',
            source='manual', assigned_to=self.rep, next_follow_up_date=self.FOLLOW_UP,
            follow_up_has_time=True, preferred_contact_method='phone',
            next_action='call', detailed_next_action='Confirm pricing',
            follow_up_scheduled_at=wall(2026, 12, 1),
        )
        defaults.update(kw)
        return Lead.objects.create(**defaults)

    def _reminders(self, user=None):
        qs = Notification.objects.filter(verb='follow_up_reminder')
        if user:
            qs = qs.filter(recipient=user)
        return list(qs.order_by('created_at'))

    def test_day_before_reminder_copy_on_every_channel(self):
        lead = self._lead()
        result = process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
        self.assertEqual(result['emitted'], 1)

        [note] = self._reminders(self.rep)
        self.assertEqual(note.title, 'Follow-up reminder: Taylor Lead')
        self.assertEqual(
            note.description,
            'Heads up! Your follow-up with Taylor Lead is scheduled for tomorrow via Phone.',
        )
        self.assertEqual(note.target_url, f'/events/{self.workspace.id}/leads/{lead.slug or lead.id}')
        self.assertEqual(self.push.call_args.kwargs['title'], 'Reminder to follow up tomorrow: Taylor Lead')
        self.assertEqual(self.push.call_args.kwargs['body'], 'Your follow-up with Taylor Lead is due tomorrow.')
        email = self.email.call_args.kwargs
        self.assertEqual(email['subject'], 'Reminder 👋 Follow up tomorrow with Taylor Lead from Summit')
        props = email['props']
        self.assertEqual(
            props['intro'],
            'Here’s a quick heads up that you have a follow-up scheduled for **tomorrow** '
            f'in your workspace {self.workspace.name} on Pana Outbound.',
        )
        self.assertEqual(
            [(d['label'], d['value']) for d in props['details']],
            [
                ('Lead Name', 'Taylor Lead'),
                ('Event', 'Summit'),
                ('Follow-up date', 'Dec 10, 2026 at 3:00 PM UTC'),
                ('How to reach them', 'Phone'),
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

    def test_day_before_reminder_without_contact_mode(self):
        self._lead(preferred_contact_method='')
        process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
        [note] = self._reminders(self.rep)
        self.assertEqual(note.description, 'Heads up! Your follow-up with Taylor Lead is due tomorrow.')
        labels = [d['label'] for d in self.email.call_args.kwargs['props']['details']]
        self.assertNotIn('How to reach them', labels)

    def test_hour_before_reminder_copy(self):
        self._lead()
        process_due_lead_follow_up_reminders(now=self.HOUR_BEFORE)
        [note] = self._reminders(self.rep)
        self.assertEqual(note.description, 'Heads up! Your follow-up with Taylor Lead is in 1 hour, at 3:00 PM UTC via Phone.')
        self.assertEqual(self.push.call_args.kwargs['title'], 'Follow-up in 1 hour: Taylor Lead')
        self.assertEqual(self.email.call_args.kwargs['subject'], 'Reminder 👋 Follow up in 1 hour with Taylor Lead from Summit')

    def test_each_reminder_goes_out_once(self):
        self._lead()
        for _ in range(3):
            process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
        process_due_lead_follow_up_reminders(now=self.DAY_BEFORE + timedelta(minutes=5))
        self.assertEqual(len(self._reminders()), 1)
        self.assertEqual(self.email.call_count, 1)
        self.assertEqual(NotificationEvent.objects.filter(event_type='lead.follow_up_reminder').count(), 1)

    def test_no_duplicate_emails_when_in_app_is_off(self):
        # Without an in-app row, only event-level de-duplication stops repeats.
        NotificationPreference.objects.filter(user=self.rep, category='lead').update(in_app_enabled=False)
        self._lead()
        for _ in range(3):
            process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
        self.assertEqual(self._reminders(), [])
        self.assertEqual(self.email.call_count, 1)

    def test_email_unticked_sends_reminder_without_email(self):
        NotificationPreference.objects.filter(user=self.rep, category='lead').update(email_enabled=False)
        self._lead()
        process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
        self.assertEqual(len(self._reminders(self.rep)), 1)
        self.email.assert_not_called()

    def test_both_unticked_sends_no_reminder(self):
        NotificationPreference.objects.filter(user=self.rep, category='lead').update(
            in_app_enabled=False, email_enabled=False,
        )
        self._lead()
        process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
        self.assertEqual(self._reminders(), [])
        self.push.assert_not_called()
        self.email.assert_not_called()

    def test_reassigned_lead_reminds_the_current_assignee(self):
        lead = self._lead()
        Lead.objects.filter(pk=lead.pk).update(assigned_to=self.rep2)
        process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
        self.assertEqual(self._reminders(self.rep), [])
        self.assertEqual(len(self._reminders(self.rep2)), 1)

    def test_moved_follow_up_drops_old_reminders_and_gets_new_ones(self):
        lead = self._lead()
        Lead.objects.filter(pk=lead.pk).update(next_follow_up_date=wall(2026, 12, 20, 15, 0))
        process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
        self.assertEqual(self._reminders(), [])
        process_due_lead_follow_up_reminders(now=wall(2026, 12, 19, 15, 5))
        self.assertEqual(len(self._reminders()), 1)

    def test_reminder_queued_before_a_move_is_not_sent(self):
        lead = self._lead()
        event = NotificationEvent.objects.create(
            workspace=self.workspace, event_type='lead.follow_up_reminder',
            payload={
                'lead_id': str(lead.id), 'assigned_to_id': str(self.rep.id), 'kind': '1_day_before',
                'follow_up_at': lead.next_follow_up_date.isoformat(), 'idempotency_key': 'k1',
            },
        )
        Lead.objects.filter(pk=lead.pk).update(next_follow_up_date=wall(2026, 12, 20, 15, 0))
        handle_lead_follow_up_reminder(event)
        self.assertEqual(self._reminders(), [])

    def test_completed_or_cancelled_follow_ups_get_no_reminders(self):
        for status in (IndividualFollowUp.STATUS_COMPLETED, IndividualFollowUp.STATUS_CANCELLED):
            with self.subTest(status=status):
                Lead.objects.all().delete()
                NotificationEvent.objects.all().delete()
                lead = self._lead()
                IndividualFollowUp.objects.create(
                    workspace=self.workspace, owner=self.rep, contact=lead,
                    next_follow_up_at=lead.next_follow_up_date, status=status,
                )
                process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
                self.assertEqual(self._reminders(), [])

    def test_open_follow_up_row_still_reminds(self):
        lead = self._lead()
        IndividualFollowUp.objects.create(
            workspace=self.workspace, owner=self.rep, contact=lead,
            next_follow_up_at=lead.next_follow_up_date, status=IndividualFollowUp.STATUS_TODO,
        )
        process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
        self.assertEqual(len(self._reminders()), 1)

    def test_reminder_setting_none_sends_nothing(self):
        self._lead(follow_up_reminder='none')
        process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
        process_due_lead_follow_up_reminders(now=self.HOUR_BEFORE)
        self.assertEqual(self._reminders(), [])

    def test_three_days_before_when_asked_for(self):
        self._lead(follow_up_reminder='3_days_before')
        process_due_lead_follow_up_reminders(now=wall(2026, 12, 7, 15, 5))
        [note] = self._reminders()
        self.assertIn('in 3 days', note.description)

    def test_assignee_who_left_the_workspace_gets_nothing(self):
        WorkspaceMembership.objects.filter(user=self.rep).update(is_active=False)
        self._lead()
        process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
        self.assertEqual(self._reminders(), [])

    def test_assignee_from_another_workspace_gets_nothing(self):
        other = Workspace.objects.create(name='Other', plan_tier='team_professional', metadata={'plan_segment': 'team'})
        other_event = Event.objects.create(workspace=other, name='Elsewhere', owner=self.rep, start_date='2026-12-01')
        self._lead(workspace=other, event=other_event)  # rep is not a member of `other`
        process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
        self.assertEqual(self._reminders(), [])

    def test_timezone_moves_the_send_time(self):
        # 3:00 PM picked in India is 09:30 UTC: the day-before reminder is due at 09:30 UTC.
        self._lead(follow_up_timezone='Asia/Kolkata')
        process_due_lead_follow_up_reminders(now=wall(2026, 12, 9, 9, 29))
        self.assertEqual(self._reminders(), [])
        process_due_lead_follow_up_reminders(now=wall(2026, 12, 9, 9, 35))
        self.assertEqual(len(self._reminders()), 1)
        details = {d['label']: d['value'] for d in self.email.call_args.kwargs['props']['details']}
        self.assertEqual(details['Follow-up date'], 'Dec 10, 2026 at 3:00 PM IST')

    def test_olai_reminders_need_the_team_plan(self):
        Workspace.objects.filter(pk=self.workspace.pk).update(
            plan_tier='olai_pro', metadata={'plan_segment': 'individual'},
        )
        self._lead()
        process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
        self.assertEqual(self._reminders(), [])

        Workspace.objects.filter(pk=self.workspace.pk).update(plan_tier='olai_team')
        process_due_lead_follow_up_reminders(now=self.DAY_BEFORE + timedelta(minutes=5))
        self.assertEqual(len(self._reminders()), 1)

    def test_events_reminders_on_free_plan(self):
        Workspace.objects.filter(pk=self.workspace.pk).update(plan_tier='free')
        self._lead()
        process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
        self.assertEqual(len(self._reminders()), 1)

    def test_event_queued_by_the_previous_scan_is_still_handled(self):
        lead = self._lead()
        key = f'lead.follow_up_reminder:{lead.id}:1_day_before:{lead.next_follow_up_date.isoformat()}'
        event = NotificationEvent.objects.create(
            workspace=self.workspace, event_type='lead.follow_up_reminder',
            payload={
                'lead_id': str(lead.id), 'assigned_to_id': str(self.rep.id),
                'display_name': 'Taylor Lead', 'idempotency_key': key, 'description': 'old copy',
            },
        )
        handle_lead_follow_up_reminder(event)
        [note] = self._reminders()
        self.assertIn('tomorrow', note.description)

    def test_reminder_already_sent_by_the_previous_scan_is_not_repeated(self):
        lead = self._lead()
        key = f'lead.follow_up_reminder:{lead.id}:1_day_before:{lead.next_follow_up_date.isoformat()}'
        Notification.objects.create(
            workspace=self.workspace, recipient=self.rep, category='lead', verb='follow_up_reminder',
            title='old', idempotency_key=key,
        )
        process_due_lead_follow_up_reminders(now=self.DAY_BEFORE)
        self.assertEqual(len(self._reminders()), 1)  # only the old one
        self.email.assert_not_called()

    def test_celery_task_runs_the_scan(self):
        from apps.leads.tasks import process_due_lead_follow_up_reminders as task

        result = task()
        self.assertIn('checked', result)
