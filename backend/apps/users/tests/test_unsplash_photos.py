from unittest.mock import Mock, patch

from django.test import SimpleTestCase, override_settings
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.users.api.unsplash import map_unsplash_photo, unsplash_photos_view


class UnsplashPhotoMappingTests(SimpleTestCase):
    def test_maps_landscape_url_and_attribution(self):
        mapped = map_unsplash_photo(
            {
                "id": "abc123",
                "alt_description": "Hot air balloons",
                "urls": {
                    "raw": "https://images.unsplash.com/photo-abc",
                    "small": "https://images.unsplash.com/photo-abc?w=400",
                },
                "user": {
                    "name": "Ada Lovelace",
                    "links": {"html": "https://unsplash.com/@ada"},
                },
            }
        )
        self.assertEqual(mapped["id"], "abc123")
        self.assertIn("w=1920", mapped["imageUrl"])
        self.assertIn("utm_source=pana", mapped["photographerUrl"])
        self.assertEqual(mapped["photographerName"], "Ada Lovelace")


@override_settings(UNSPLASH_ACCESS_KEY="")
class UnsplashPhotosViewTests(SimpleTestCase):
    def test_unconfigured_returns_empty_results(self):
        factory = APIRequestFactory()
        request = factory.get("/api/v1/users/unsplash/photos/")
        force_authenticate(request, user=Mock(is_authenticated=True))
        response = unsplash_photos_view(request)
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.data["configured"])
        self.assertEqual(response.data["results"], [])

    @override_settings(UNSPLASH_ACCESS_KEY="test-key")
    @patch("apps.users.api.unsplash.requests.get")
    def test_search_uses_landscape_orientation(self, get):
        get.return_value = Mock(
            status_code=200,
            json=lambda: {"results": [{"id": "p1", "urls": {}, "user": {}}]},
            raise_for_status=lambda: None,
        )
        factory = APIRequestFactory()
        request = factory.get("/api/v1/users/unsplash/photos/", {"query": "office"})
        force_authenticate(request, user=Mock(is_authenticated=True))
        response = unsplash_photos_view(request)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["configured"])
        self.assertEqual(response.data["results"][0]["id"], "p1")
        _, kwargs = get.call_args
        self.assertEqual(kwargs["params"]["orientation"], "landscape")
        self.assertEqual(kwargs["params"]["query"], "office")
        self.assertEqual(kwargs["headers"]["Authorization"], "Client-ID test-key")
