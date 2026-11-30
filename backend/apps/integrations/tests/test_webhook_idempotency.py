"""Tests for integration webhook idempotency (Phase 6)."""

from django.test import TestCase

from apps.integrations.models import IntegrationWebhookEvent
from apps.integrations.services.webhook_idempotency import (
    claim_webhook_events,
    extract_dedupe_keys,
    release_webhook_events,
)


class WebhookIdempotencyTests(TestCase):
    def test_hubspot_dedupe_keys_from_batch(self):
        payload = [
            {'eventId': 101, 'subscriptionType': 'contact.propertyChange'},
            {'eventId': 102, 'subscriptionType': 'contact.creation'},
        ]
        keys = extract_dedupe_keys('hubspot', 'ws-1', payload)
        self.assertEqual(len(keys), 2)
        self.assertTrue(all(k[0].startswith('hubspot:ws-1:') for k in keys))

    def test_claim_is_idempotent(self):
        payload = {'event': 'invitee.created', 'payload': {'uri': 'https://api.calendly.com/x'}}
        claimed, all_new = claim_webhook_events('calendly', None, payload)
        self.assertTrue(all_new)
        self.assertEqual(len(claimed), 1)
        self.assertEqual(IntegrationWebhookEvent.objects.count(), 1)

        _, all_new_again = claim_webhook_events('calendly', None, payload)
        self.assertFalse(all_new_again)

    def test_release_allows_retry(self):
        payload = {'event': 'invitee.canceled', 'payload': {'uri': 'https://api.calendly.com/y'}}
        claimed, _ = claim_webhook_events('calendly', None, payload)
        release_webhook_events(claimed)
        self.assertEqual(IntegrationWebhookEvent.objects.count(), 0)

        _, all_new = claim_webhook_events('calendly', None, payload)
        self.assertTrue(all_new)

    def test_zoho_crm_dedupe_keys_from_ids(self):
        payload = {
            'module': 'Contacts', 'event': 'Contacts.edit', 'operation': 'update',
            'server_time': 1760000000000, 'ids': ['111', '222'],
        }
        keys = extract_dedupe_keys('zoho-crm', 'ws-1', payload)

        self.assertEqual(len(keys), 2)
        self.assertIn(('zoho-crm:ws-1:contacts:Contacts.edit:update:1760000000000:111', 'Contacts.edit'), keys)
        self.assertIn(('zoho-crm:ws-1:contacts:Contacts.edit:update:1760000000000:222', 'Contacts.edit'), keys)

    def test_zoho_crm_claim_is_idempotent(self):
        payload = {'module': 'Contacts', 'event': 'Contacts.edit', 'server_time': 1, 'ids': ['abc123']}
        claimed, all_new = claim_webhook_events('zoho-crm', 'ws-zoho', payload)
        self.assertTrue(all_new)
        self.assertEqual(len(claimed), 1)
        self.assertEqual(IntegrationWebhookEvent.objects.count(), 1)

        _, all_new_again = claim_webhook_events('zoho-crm', 'ws-zoho', payload)
        self.assertFalse(all_new_again)

    def test_zoho_crm_second_edit_of_a_contact_is_not_a_duplicate(self):
        first = {'module': 'Contacts', 'operation': 'update', 'server_time': 1000, 'ids': ['abc123'], 'token': 't'}
        second = dict(first, server_time=2000)

        self.assertTrue(claim_webhook_events('zoho-crm', 'ws-zoho', first)[1])
        self.assertTrue(claim_webhook_events('zoho-crm', 'ws-zoho', second)[1])
        # A retried delivery of the first edit is still caught.
        self.assertFalse(claim_webhook_events('zoho-crm', 'ws-zoho', first)[1])

    def test_pipedrive_second_edit_of_a_person_is_not_a_duplicate(self):
        first = {'meta': {'action': 'updated', 'v': 1, 'timestamp_micro': 111}, 'current': {'id': 77}}
        second = {'meta': {'action': 'updated', 'v': 1, 'timestamp_micro': 222}, 'current': {'id': 77}}

        self.assertTrue(claim_webhook_events('pipedrive', 'ws-pd', first)[1])
        self.assertTrue(claim_webhook_events('pipedrive', 'ws-pd', second)[1])
        self.assertFalse(claim_webhook_events('pipedrive', 'ws-pd', first)[1])

    def test_pipedrive_v2_uses_the_correlation_id(self):
        payload = {'meta': {'action': 'change', 'version': '2.0', 'correlation_id': 'c-1'}, 'data': {'id': 5}}
        keys = extract_dedupe_keys('pipedrive', 'ws-pd', payload)
        self.assertEqual(keys, [('pipedrive:ws-pd:change:5:2.0:c-1', 'change')])
