"""Three webhook defects that quietly corrupted state.

Meta gives no ordering guarantee and redelivers anything it did not get a prompt
200 for. Nothing here accounted for either:

  #10  a late 'sent' arriving after 'read' overwrote it, so delivery and read
       rates were under-reported by an amount nobody could measure;
  #11  a redelivered batch was processed again from scratch;
  #18  the RSVP branch read the status, compared, then wrote — so two concurrent
       deliveries of one reply both fired the signal and advanced the same
       person's campaign twice.
"""

from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from apps.events.models.event import Event
from apps.events.models.invitation import EventInvitation
from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models import WhatsAppMessageLog, WhatsAppWebhookEvent
from apps.whatsapp.services.webhook import (
    claim_rsvp_transition,
    payload_fingerprint,
    process_webhook_payload,
    status_moves_forward,
)
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

PHONE = '919000000091'


class StatusOrderingTest(TestCase):
    """#10 — statuses may only move forward."""

    def test_normal_progression_is_allowed(self):
        self.assertTrue(status_moves_forward('queued', 'sent'))
        self.assertTrue(status_moves_forward('sent', 'delivered'))
        self.assertTrue(status_moves_forward('delivered', 'read'))

    def test_going_backwards_is_refused(self):
        self.assertFalse(status_moves_forward('read', 'sent'))
        self.assertFalse(status_moves_forward('read', 'delivered'))
        self.assertFalse(status_moves_forward('delivered', 'sent'))

    def test_the_same_status_twice_is_not_progress(self):
        self.assertFalse(status_moves_forward('read', 'read'))

    def test_failed_is_terminal(self):
        # A message that failed did not get read afterwards.
        self.assertTrue(status_moves_forward('read', 'failed'))
        self.assertFalse(status_moves_forward('failed', 'read'))
        self.assertFalse(status_moves_forward('failed', 'delivered'))

    def test_an_unknown_status_is_recorded_rather_than_dropped(self):
        # A status Meta adds later should not be silently discarded by a table
        # written before it existed.
        self.assertTrue(status_moves_forward('sent', 'something_new'))

    def test_an_empty_status_is_not_progress(self):
        self.assertFalse(status_moves_forward('sent', None))
        self.assertFalse(status_moves_forward('sent', ''))


class StatusWebhookOrderingTest(TestCase):
    """#10 through the real webhook path."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='order@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Order WS')
        starts_at = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Order Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.log = WhatsAppMessageLog.objects.create(
            event=self.event, recipient_phone=PHONE,
            template_name='pre_event_reminder',
            message_id='wamid.ORDER', status='sent',
        )

    def _status(self, value, message_id='wamid.ORDER'):
        return {
            'entry': [{
                'changes': [{
                    'value': {
                        'statuses': [{'id': message_id, 'status': value}],
                    },
                }],
            }],
        }

    def test_a_late_sent_does_not_undo_a_read(self):
        process_webhook_payload(self._status('read'))
        process_webhook_payload(self._status('sent'))

        self.log.refresh_from_db()
        self.assertEqual(self.log.status, 'read')

    def test_progress_still_lands(self):
        process_webhook_payload(self._status('delivered'))
        self.log.refresh_from_db()
        self.assertEqual(self.log.status, 'delivered')

        process_webhook_payload(self._status('read'))
        self.log.refresh_from_db()
        self.assertEqual(self.log.status, 'read')

    def test_a_failure_still_overrides_a_read(self):
        process_webhook_payload(self._status('read'))
        process_webhook_payload(self._status('failed'))

        self.log.refresh_from_db()
        self.assertEqual(self.log.status, 'failed')


class WebhookDedupTest(TestCase):
    """#11 — a redelivered payload is processed at most once."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='dedup@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Dedup WS')
        starts_at = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Dedup Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )

    def _payload(self, status='delivered'):
        return {
            'entry': [{
                'changes': [{
                    'value': {
                        'statuses': [{'id': 'wamid.DEDUP', 'status': status}],
                    },
                }],
            }],
        }

    def test_the_same_payload_is_recorded_once(self):
        process_webhook_payload(self._payload())
        process_webhook_payload(self._payload())
        process_webhook_payload(self._payload())

        self.assertEqual(WhatsAppWebhookEvent.objects.count(), 1)

    def test_a_different_payload_is_processed(self):
        process_webhook_payload(self._payload('delivered'))
        process_webhook_payload(self._payload('read'))

        self.assertEqual(WhatsAppWebhookEvent.objects.count(), 2)

    def test_key_order_does_not_change_the_fingerprint(self):
        # json.dumps(sort_keys=True) — otherwise a re-serialised redelivery
        # would look like a new payload and defeat the whole table.
        a = {'entry': [{'id': '1', 'changes': []}]}
        b = {'entry': [{'changes': [], 'id': '1'}]}
        self.assertEqual(payload_fingerprint(a), payload_fingerprint(b))

    def test_different_payloads_hash_differently(self):
        self.assertNotEqual(
            payload_fingerprint({'a': 1}), payload_fingerprint({'a': 2}),
        )


class RsvpClaimTest(TestCase):
    """#18 — the RSVP transition is won by exactly one caller."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='claim@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Claim WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        starts_at = timezone.now() + timedelta(days=2)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Claim Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.invitation = EventInvitation.objects.create(
            event=self.event, phone=PHONE, name='R',
            status='invited', last_message_id='wamid.RSVP',
        )
        Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name='R', primary_phone=PHONE),
            first_name='R', phone=PHONE, source='form',
        )

    def test_the_first_claim_wins_and_the_second_does_not(self):
        self.assertTrue(claim_rsvp_transition(self.invitation, 'accepted'))
        self.assertFalse(claim_rsvp_transition(self.invitation, 'accepted'))

    def test_a_claim_updates_the_row_and_the_instance(self):
        claim_rsvp_transition(self.invitation, 'accepted')

        self.assertEqual(self.invitation.status, 'accepted')
        self.invitation.refresh_from_db()
        self.assertEqual(self.invitation.status, 'accepted')

    def test_a_stale_in_memory_status_cannot_re_fire_the_claim(self):
        """The race, reproduced.

        Two workers each hold their own copy of the invitation read before
        either wrote. Under read-compare-save both saw 'invited', both saved and
        both fired the signal. The conditional UPDATE settles it in the database.
        """
        worker_a = EventInvitation.objects.get(pk=self.invitation.pk)
        worker_b = EventInvitation.objects.get(pk=self.invitation.pk)
        self.assertEqual(worker_a.status, 'invited')
        self.assertEqual(worker_b.status, 'invited')

        self.assertTrue(claim_rsvp_transition(worker_a, 'accepted'))
        self.assertFalse(claim_rsvp_transition(worker_b, 'accepted'))

    def test_a_redelivered_accept_fires_the_signal_once(self):
        from apps.whatsapp.signals import rsvp_accepted

        fired = []
        rsvp_accepted.connect(lambda **kw: fired.append(kw['invite']), weak=False)
        try:
            payload = {
                'entry': [{
                    'changes': [{
                        'value': {
                            'messages': [{
                                'from': PHONE,
                                'type': 'button',
                                'button': {'payload': 'accept'},
                                'context': {'id': 'wamid.RSVP'},
                            }],
                        },
                    }],
                }],
            }
            process_webhook_payload(payload)
            # Meta redelivering the identical batch.
            process_webhook_payload(payload)
        finally:
            rsvp_accepted.disconnect(dispatch_uid=None)

        self.assertEqual(len(fired), 1)
        self.invitation.refresh_from_db()
        self.assertEqual(self.invitation.status, 'accepted')
