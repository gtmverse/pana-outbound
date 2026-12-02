"""Slack/Teams mention posts name the mentioned users instead of saying "you".

In-app notifications are created one per recipient, so "X mentioned you" reads
correctly there. Slack and Teams post once into a shared workspace channel, so
the same string told every reader in the channel that they had been tagged.
"""


from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.notifications.handlers.mentions import format_mentioned_names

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

