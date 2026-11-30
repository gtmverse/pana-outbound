"""Slack/Teams mention posts name the mentioned users instead of saying "you".

In-app notifications are created one per recipient, so "X mentioned you" reads
correctly there. Slack and Teams post once into a shared workspace channel, so
the same string told every reader in the channel that they had been tagged.
"""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.notifications.handlers.event import handle_event_note_mentioned
from apps.notifications.handlers.mentions import format_mentioned_names
from apps.notifications.models import NotificationEvent
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class FormatMentionedNamesTests(TestCase):
    class _U:
        def __init__(self, name='', email=''):
            self.name = name
            self.email = email

    def test_single_name(self):
        self.assertEqual(format_mentioned_names([self._U('Rohan Shah')]), 'Rohan Shah')

    def test_two_names_joined_with_and(self):
        self.assertEqual(
            format_mentioned_names([self._U('Rohan Shah'), self._U('Yash Jadhav')]),
            'Rohan Shah and Yash Jadhav',
        )

    def test_three_names_use_serial_comma_list(self):
        self.assertEqual(
            format_mentioned_names([
                self._U('Rohan Shah'),
                self._U('Yash Jadhav'),
                self._U('Priya R'),
            ]),
            'Rohan Shah, Yash Jadhav and Priya R',
        )

    def test_falls_back_to_email_then_placeholder(self):
        self.assertEqual(
            format_mentioned_names([self._U('', 'rohan@test.com')]), 'rohan@test.com'
        )
        self.assertEqual(format_mentioned_names([self._U('', '')]), 'someone')
        self.assertEqual(format_mentioned_names([]), 'someone')


class EventNoteMentionChannelCopyTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Pana Outbound')
        self.actor = User.objects.create_user(
            email='yash@test.com', password='x', name='Yash Jadhav'
        )
        self.mentioned = User.objects.create_user(
            email='rohan@test.com', password='x', name='Rohan Shah'
        )
        for user in (self.actor, self.mentioned):
            WorkspaceMembership.objects.create(
                workspace=self.workspace, user=user, role='admin', is_active=True
            )

    def _fire(self, mentioned_users):
        event = NotificationEvent.objects.create(
            workspace=self.workspace,
            event_type='event.note_mentioned',
            payload={
                'event_id': 'ba3a1b1e-0000-4000-8000-000000000001',
                'note_id': 'ba3a1b1e-0000-4000-8000-000000000002',
                'actor_id': str(self.actor.id),
                'mentioned_user_ids': [str(u.id) for u in mentioned_users],
                'event_name': 'Global Fintech Fest 2026',
                'body_preview': 'Great Event, good footfall',
            },
            status='pending',
        )
        with patch(
            'apps.notifications.services._trigger_slack'
        ) as slack, patch('apps.notifications.services._trigger_teams') as teams:
            handle_event_note_mentioned(event)
        return slack, teams

    def test_slack_post_names_the_mentioned_user(self):
        slack, teams = self._fire([self.mentioned])

        slack.assert_called_once()
        self.assertEqual(
            slack.call_args.kwargs['title'],
            'Yash Jadhav mentioned Rohan Shah on event Global Fintech Fest 2026',
        )
        self.assertEqual(
            teams.call_args.kwargs['title'],
            'Yash Jadhav mentioned Rohan Shah on event Global Fintech Fest 2026',
        )

    def test_in_app_notification_still_says_you(self):
        self._fire([self.mentioned])

        notification = self.mentioned.notifications.get()
        self.assertEqual(
            notification.title,
            'Yash Jadhav mentioned you on event Global Fintech Fest 2026',
        )

    def test_slack_post_lists_every_mentioned_user(self):
        second = User.objects.create_user(
            email='priya@test.com', password='x', name='Priya R'
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=second, role='admin', is_active=True
        )

        slack, _ = self._fire([self.mentioned, second])

        title = slack.call_args.kwargs['title']
        self.assertIn('Rohan Shah', title)
        self.assertIn('Priya R', title)
        self.assertNotIn('you', title)
