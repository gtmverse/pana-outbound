from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.users.models import IndividualQrLink, IndividualQrScan
from apps.users.models.user import User
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


@override_settings(RATELIMIT_ENABLE=False)
class IndividualQrLinkTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="qr-owner@example.com", password="password")
        self.other = User.objects.create_user(email="qr-other@example.com", password="password")
        self.workspace = Workspace.objects.create(name="QR WS", owner=self.user)
        WorkspaceMembership.objects.create(
            user=self.user,
            workspace=self.workspace,
            role="owner",
            is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/users/workspaces/{self.workspace.id}/individual-qr/"

    def test_saves_multi_link_and_records_a_scan(self):
        response = self.client.post(
            self.url,
            {
                "kind": "multi",
                "title": "Talks",
                "trackGps": True,
                "links": [
                    {"label": "Site", "url": "https://example.com"},
                    {"label": "", "url": ""},
                ],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        slug = response.data["slug"]
        self.assertEqual(response.data["links"], [{"label": "Site", "url": "https://example.com"}])

        public = self.client.get(f"/api/public/individual-qr/{slug}/")
        self.assertEqual(public.status_code, 200)
        self.assertTrue(public.data["trackGps"])

        scan = APIClient().post(
            f"/api/public/individual-qr/{slug}/scan/",
            {"latitude": 12.9, "longitude": 77.5},
            format="json",
        )
        self.assertEqual(scan.status_code, 200)
        self.assertEqual(IndividualQrScan.objects.filter(link__slug=slug).count(), 1)

        summary = self.client.get(f"{self.url}summary/")
        self.assertEqual(summary.status_code, 200)
        match = next(row for row in summary.data["items"] if row["slug"] == slug)
        self.assertEqual(match["total"], 1)
        self.assertEqual(match["today"], 1)
        self.assertEqual(match["last7"], 1)

        updated = self.client.post(
            self.url,
            {
                "kind": "multi",
                "slug": slug,
                "title": "Talks",
                "links": [{"label": "Docs", "url": "https://example.com/docs"}],
            },
            format="json",
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.data["slug"], slug)
        self.assertEqual(IndividualQrLink.objects.filter(slug=slug).count(), 1)

    def test_file_requires_an_upload(self):
        response = self.client.post(self.url, {"kind": "file", "title": "Deck"}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_stranger_cannot_delete(self):
        created = self.client.post(
            self.url,
            {
                "kind": "file",
                "title": "Deck",
                "fileUrl": "https://cdn.example.com/deck.pdf",
                "fileName": "deck.pdf",
            },
            format="json",
        )
        slug = created.data["slug"]
        other = APIClient()
        other.force_authenticate(user=self.other)
        denied = other.delete(f"/api/v1/users/workspaces/{self.workspace.id}/individual-qr/{slug}/")
        self.assertEqual(denied.status_code, 404)
        self.assertTrue(IndividualQrLink.objects.filter(slug=slug).exists())

        removed = self.client.delete(f"/api/v1/users/workspaces/{self.workspace.id}/individual-qr/{slug}/")
        self.assertEqual(removed.status_code, 204)
        self.assertFalse(IndividualQrLink.objects.filter(slug=slug).exists())
