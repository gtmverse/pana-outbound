"""manage.py olai_lifecycle_report: read-only report and guarded backdating."""

import datetime as dt
from io import StringIO
from unittest.mock import patch

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import override_settings
from django.utils import timezone

from apps.olai_lifecycle.models import LifecycleEmailSend
from apps.olai_lifecycle.services.dispatch import process_send, queue_send
from apps.olai_lifecycle.tests.test_lifecycle_emails import (
    FIND_SUBMISSION,
    GET_CONTACT,
    SUBMIT_FORM,
    LifecycleTestBase,
    later,
)


class ReportCommandTests(LifecycleTestBase):
    def report(self, *args):
        out = StringIO()
        call_command('olai_lifecycle_report', *args, stdout=out)
        return out.getvalue()

    def test_reports_rows_and_hubspot_match(self):
        user, _ = self.make_olai_user(card_done=True)
        send, _ = queue_send(user, LifecycleEmailSend.INCOMPLETE_SIGNUP)
        with patch(GET_CONTACT, return_value=None), patch(SUBMIT_FORM):
            process_send(send.pk, now=later(25))

        with patch(FIND_SUBMISSION, return_value=True) as find, patch(
            GET_CONTACT, return_value={'hs_email_optout': 'false'}
        ):
            output = self.report(user.email, '--check-hubspot')

        self.assertIn('incomplete_signup  status=submitted', output)
        self.assertIn('resume: payment', output)
        self.assertIn('HubSpot form submission since dispatch: FOUND', output)
        self.assertIn('hs_email_optout=false', output)
        self.assertEqual(find.call_args.args[1], user.email)

    def test_backdate_refused_unless_allowed(self):
        user, _ = self.make_olai_user()
        with self.assertRaises(CommandError):
            self.report(user.email, '--backdate-hours', '25')

    @override_settings(OLAI_LIFECYCLE_ALLOW_BACKDATE=True)
    def test_backdate_moves_created_at_and_flags_cutoff(self):
        user, _ = self.make_olai_user()
        output = self.report(user.email, '--backdate-hours', '25')
        user.refresh_from_db()
        self.assertLess(user.created_at, timezone.now() - dt.timedelta(hours=24))
        self.assertIn('reminder decision                SEND', output)

        with override_settings(OLAI_LIFECYCLE_CUTOFF=timezone.now().isoformat()):
            output = self.report(user.email, '--backdate-hours', '25')
        self.assertIn('before OLAI_LIFECYCLE_CUTOFF', output)
        self.assertIn('before_release_cutoff', output)
