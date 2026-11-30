"""Connection-request notes are capped at 3 per LinkedIn account per day.

With "Send note with connection request" on, only an account's first three invites
of the day carry the note; every invite after that is still sent — just without one.
The cap belongs to the LinkedIn account, so it holds across campaigns and is not
softened by leads spilling over to the next day.
"""

from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.test import TestCase
from django.utils import timezone

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInEnrollmentStatus,
    LinkedInSequence,
    LinkedInSequenceEnrollment,
    LinkedInSequenceStatus,
    LinkedInSequenceStep,
)
from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step
from apps.workspaces.models import Workspace

NOTE_TEXT = 'Hi {{First Name}}, I came across your profile'


class ConnectionRequestNoteLimitTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Note Limit WS')
        self.connection_a = self._connection('acc_note_a', 'sender_a', is_default=True)
        self.connection_b = self._connection('acc_note_b', 'sender_b')
        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection_a,
            name='Note Limit Sequence',
            status=LinkedInSequenceStatus.ACTIVE,
        )
        self.step_invite = LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            action_type='connection_request',
            message_text=NOTE_TEXT,
            send_note=True,
        )

    def _connection(self, account_id, username, *, is_default=False):
        return LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id=account_id,
            linkedin_username=username,
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=is_default,
            connection_request_daily_limit=30,
        )

    def _lead(self, idx):
        email = f'note_lead_{idx}@x.com'
        return Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email=email, full_name=f'Note Lead {idx}'),
            email=email,
            first_name=f'Lead{idx}',
            linkedin_url=f'https://linkedin.com/in/note-lead-{idx}',
            consent_given=True,
        )

    def _send(self, idx, connection, *, send_invitation=None):
        """Run the invite step for a fresh lead and return the note passed to Unipile."""
        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=self._lead(idx),
            sender_connection=connection,
            status=LinkedInEnrollmentStatus.ACTIVE,
            current_step=self.step_invite,
            current_step_order=self.step_invite.step_order,
        )
        with patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as mock_cls:
            client = MagicMock()
            mock_cls.return_value = client
            client.get_profile.return_value = {
                'provider_id': f'prov_note_{idx}',
                'network_distance': 'THIRD_DEGREE',
            }
            if send_invitation is not None:
                client.send_invitation.side_effect = send_invitation
            else:
                client.send_invitation.return_value = {'invitation_id': f'inv_{idx}'}
            result = send_linkedin_sequence_step(enrollment)

        note = None
        if client.send_invitation.call_args is not None:
            note = client.send_invitation.call_args[0][2]
        return result, note

    def _notes_for(self, connection, count, *, start=0):
        return [self._send(start + i, connection)[1] for i in range(count)]

    def test_only_first_three_requests_carry_a_note(self):
        notes = self._notes_for(self.connection_a, 5)

        self.assertTrue(all(n for n in notes[:3]), f'First 3 invites should carry a note: {notes}')
        self.assertEqual([None, None], notes[3:], 'Invites past the daily note cap go out note-free.')

        self.connection_a.refresh_from_db()
        self.assertEqual(self.connection_a.connection_request_note_daily_send_count, 3)
        # The invites themselves are unaffected — all five were sent.
        self.assertEqual(self.connection_a.connection_request_daily_send_count, 5)

    def test_note_allowance_is_per_account(self):
        """10 leads over 2 accounts: each account gets its own 3 noted invites."""
        notes_a = self._notes_for(self.connection_a, 5)
        notes_b = self._notes_for(self.connection_b, 5, start=100)

        for label, notes in (('A', notes_a), ('B', notes_b)):
            self.assertEqual(
                3, sum(1 for n in notes if n),
                f'Account {label} should send exactly 3 noted invites, got {notes}',
            )

    def test_allowance_resets_the_next_day(self):
        """Leads pushed to the next day get a fresh allowance of 3 — never more."""
        self._notes_for(self.connection_a, 4)

        # Roll the account's counters back a day, the way the nightly reset / next
        # day's first send sees them.
        LinkedInConnection.objects.filter(pk=self.connection_a.pk).update(
            daily_send_reset_at=timezone.localdate() - timedelta(days=1),
        )

        notes = self._notes_for(self.connection_a, 4, start=200)
        self.assertEqual(3, sum(1 for n in notes if n), f'Day two allows 3 notes again: {notes}')

        self.connection_a.refresh_from_db()
        self.assertEqual(self.connection_a.connection_request_note_daily_send_count, 3)

    def test_send_note_off_never_consumes_the_allowance(self):
        self.step_invite.send_note = False
        self.step_invite.save(update_fields=['send_note'])

        _, note = self._send(300, self.connection_a)
        self.assertIsNone(note)

        self.connection_a.refresh_from_db()
        self.assertEqual(self.connection_a.connection_request_note_daily_send_count, 0)

    def test_failed_send_gives_the_note_back(self):
        """A provider failure must not burn one of the three noted invites."""
        self._send(400, self.connection_a, send_invitation=RuntimeError('provider exploded'))

        self.connection_a.refresh_from_db()
        self.assertEqual(self.connection_a.connection_request_note_daily_send_count, 0)
        self.assertEqual(self.connection_a.connection_request_daily_send_count, 0)

        notes = self._notes_for(self.connection_a, 3, start=500)
        self.assertEqual(3, sum(1 for n in notes if n))
