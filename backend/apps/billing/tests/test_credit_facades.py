from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from apps.billing.models import CreditLedgerEntry, WorkspaceCreditBalance
from apps.billing.services.credits.context import credits_scope
from apps.billing.services.credits.providers import record_apify_compute_units
from apps.integrations.services.apollo_service import ApolloService
from apps.workspaces.models import Workspace
from common.openai_json import openai_json_chat

User = get_user_model()


class _FakeResponse:
    def __init__(self, status_code=200, payload=None):
        self.status_code = status_code
        self._payload = payload or {}
        self.text = ''

    def json(self):
        return self._payload


class ApolloCreditFacadeTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Apollo Credits')

    @override_settings(APOLLO_API_KEY='test-key', PRODUCT_CREDITS_PRIMARY=False)
    @patch('apps.integrations.services.apollo_service.requests.post')
    def test_success_records_people_match(self, mock_post):
        mock_post.return_value = _FakeResponse(
            200, {'person': {'id': 'p1', 'email': 'jane@acme.com'}}
        )
        with credits_scope(
            workspace_id=self.workspace.id,
            feature='lead_enrich',
            reference_type='lead',
            reference_id='lead-1',
        ):
            person, status_code = ApolloService.match_person_params(
                email='jane@acme.com',
                reveal_personal_emails=True,
            )
        self.assertEqual(status_code, 200)
        self.assertEqual(person['id'], 'p1')
        mock_post.assert_called_once()
        _args, kwargs = mock_post.call_args
        self.assertEqual(kwargs['params']['reveal_personal_emails'], 'true')
        self.assertEqual(kwargs['json']['email'], 'jane@acme.com')
        entry = CreditLedgerEntry.objects.get()
        self.assertEqual(entry.source, 'apollo_people_match')
        self.assertEqual(entry.credits, Decimal('2.0000'))
        self.assertEqual(len(entry.metadata.get('components') or []), 2)

    @override_settings(APOLLO_API_KEY='test-key')
    @patch('apps.integrations.services.apollo_service.requests.post')
    def test_failure_does_not_record(self, mock_post):
        mock_post.return_value = _FakeResponse(404, {})
        with credits_scope(workspace_id=self.workspace.id, feature='lead_enrich'):
            person, status_code = ApolloService.match_person_params(email='none@acme.com')
        self.assertEqual(status_code, 404)
        self.assertIsNone(person)
        self.assertEqual(CreditLedgerEntry.objects.count(), 0)


class OpenAICreditFacadeTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='AI Credits')

    @override_settings(OPENAI_API_KEY='sk-test', PRODUCT_CREDITS_PRIMARY=False)
    @patch('openai.OpenAI')
    def test_records_when_usage_and_context_present(self, mock_openai):
        usage = SimpleNamespace(prompt_tokens=800, completion_tokens=200)
        message = SimpleNamespace(content='{"ok": true}')
        choice = SimpleNamespace(message=message)
        response = SimpleNamespace(choices=[choice], usage=usage)
        mock_openai.return_value.chat.completions.create.return_value = response

        with credits_scope(
            workspace_id=self.workspace.id,
            feature='event_discovery',
        ):
            data = openai_json_chat(system='sys', user='user')
        self.assertEqual(data, {'ok': True})
        entry = CreditLedgerEntry.objects.get()
        self.assertEqual(entry.source, 'openai')
        self.assertEqual(entry.raw_quantity, Decimal('1000.000000'))
        self.assertEqual(entry.credits, Decimal('1.0000'))

    @override_settings(OPENAI_API_KEY='sk-test')
    @patch('openai.OpenAI')
    def test_no_context_does_not_crash(self, mock_openai):
        usage = SimpleNamespace(prompt_tokens=10, completion_tokens=5)
        message = SimpleNamespace(content='{"ok": true}')
        response = SimpleNamespace(
            choices=[SimpleNamespace(message=message)],
            usage=usage,
        )
        mock_openai.return_value.chat.completions.create.return_value = response
        data = openai_json_chat(system='sys', user='user')
        self.assertEqual(data, {'ok': True})
        self.assertEqual(CreditLedgerEntry.objects.count(), 0)


class ApifyCreditFacadeTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Apify Credits')

    def test_run_id_is_idempotent(self):
        with credits_scope(workspace_id=self.workspace.id, feature='pre_event_scrape'):
            first = record_apify_compute_units(
                run_id='run-123',
                compute_units=0.5,
                actor='apify/linkedin-profile-scraper',
            )
            second = record_apify_compute_units(
                run_id='run-123',
                compute_units=0.5,
                actor='apify/linkedin-profile-scraper',
            )
        self.assertEqual(first.id, second.id)
        self.assertEqual(CreditLedgerEntry.objects.count(), 1)
        self.assertEqual(first.credits, Decimal('5.0000'))
        balance = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(balance.lifetime_debited, Decimal('5.0000'))

    def test_usage_total_usd_is_stored_without_changing_credits(self):
        from apps.billing.services.credits.providers import record_vendor_cost

        with credits_scope(workspace_id=self.workspace.id, feature='pre_event_scrape'):
            entry = record_apify_compute_units(
                run_id='run-usd',
                compute_units=0.2,
                actor='apify/twitter-scraper',
                usage_total_usd=1.25,
            )
        self.assertEqual(entry.metadata['vendor_cost_usd'], '1.25')
        self.assertEqual(entry.credits, Decimal('2.0000'))
        balance = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(balance.lifetime_debited, Decimal('2.0000'))

        with credits_scope(workspace_id=self.workspace.id, feature='event_discovery'):
            cost_only = record_vendor_cost(
                source='perplexity',
                vendor_cost_usd='0.012609',
                idempotency_key='perplexity:resp-1',
                metadata={'model': 'sonar'},
            )
        self.assertEqual(cost_only.credits, Decimal('0'))
        self.assertEqual(cost_only.metadata['vendor_cost_usd'], '0.012609')
        balance.refresh_from_db()
        self.assertEqual(balance.lifetime_debited, Decimal('2.0000'))
