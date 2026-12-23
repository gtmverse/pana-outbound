from django.test import RequestFactory, TestCase, override_settings

from apps.integrations.services.webhook_url import (
    build_scoped_webhook_url,
    resolve_webhook_base_url,
)


class WebhookUrlResolutionTests(TestCase):
    def setUp(self):
        self.factory = RequestFactory()

    @override_settings(API_BASE_URL='https://eventsapi.pana.space')
    def test_api_base_url_takes_priority_over_client_hint(self):
        request = self.factory.post(
            '/',
            {'webhook_base_url': 'https://mathiverse.gridapps.in'},
            content_type='application/json',
        )
        self.assertEqual(
            resolve_webhook_base_url(request),
            'https://eventsapi.pana.space',
        )

    @override_settings(API_BASE_URL='')
    def test_falls_back_to_client_hint_when_api_base_missing(self):
        from rest_framework.parsers import JSONParser
        from rest_framework.request import Request

        # Views pass a DRF Request; the hint is read from request.data.
        request = Request(
            self.factory.post(
                '/',
                {'webhook_base_url': 'https://api.example.test'},
                content_type='application/json',
            ),
            parsers=[JSONParser()],
        )
        self.assertEqual(
            resolve_webhook_base_url(request),
            'https://api.example.test',
        )

    @override_settings(API_BASE_URL='https://eventsapi.pana.space')
    def test_build_scoped_webhook_url_uses_canonical_path(self):
        request = self.factory.get('/')
        url = build_scoped_webhook_url(
            'pipedrive',
            '118fa2a0-37d0-4ab4-b4eb-37feafb04803',
            request,
        )
        self.assertEqual(
            url,
            'https://eventsapi.pana.space/api/v1/integrations/webhooks/pipedrive/'
            '118fa2a0-37d0-4ab4-b4eb-37feafb04803/',
        )
