from django.test import RequestFactory, SimpleTestCase, override_settings

from project.api.middleware import ApiVersionMiddleware
from project.api.versions import (
    is_legacy_unversioned_api_path,
    is_public_api_path,
    resolve_api_version,
)


class ApiVersionHelpersTests(SimpleTestCase):
    def test_resolve_v1_workspace_path(self):
        self.assertEqual(
            resolve_api_version('/api/v1/abc/leads/'),
            'v1',
        )

    def test_resolve_v1_auth_path(self):
        self.assertEqual(
            resolve_api_version('/api/v1/users/auth/login/'),
            'v1',
        )

    def test_public_paths_are_not_versioned(self):
        self.assertIsNone(resolve_api_version('/api/public/business-cards/x/'))
        self.assertTrue(is_public_api_path('/api/public/forms/abc/'))

    def test_legacy_auth_is_detected(self):
        self.assertTrue(is_legacy_unversioned_api_path('/api/auth/login/'))
        self.assertTrue(is_legacy_unversioned_api_path('/api/users/'))
        self.assertFalse(is_legacy_unversioned_api_path('/api/v1/users/'))
        self.assertFalse(is_legacy_unversioned_api_path('/api/public/events/'))

    @override_settings(API_VERSIONING={'SUPPORTED_VERSIONS': ['v1', 'v2']})
    def test_resolve_v2_when_enabled_in_settings(self):
        self.assertEqual(resolve_api_version('/api/v2/ws/leads/'), 'v2')


class ApiVersionMiddlewareTests(SimpleTestCase):
    def test_v1_response_includes_version_header(self):
        factory = RequestFactory()
        request = factory.get('/api/v1/ws/leads/')

        def get_response(req):
            from django.http import HttpResponse
            return HttpResponse('ok')

        response = ApiVersionMiddleware(get_response)(request)
        self.assertEqual(response['X-API-Version'], 'v1')
        self.assertEqual(request.api_version, 'v1')

    def test_legacy_response_includes_deprecation(self):
        factory = RequestFactory()
        request = factory.get('/api/auth/login/')

        def get_response(req):
            from django.http import HttpResponse
            return HttpResponse('ok')

        response = ApiVersionMiddleware(get_response)(request)
        self.assertEqual(response['Deprecation'], 'true')
        self.assertIn('successor-version', response['Link'])
