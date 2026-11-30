"""Saved lead-list views in member ui_preferences: per product, per member, per workspace."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


def _view(view_id="v1", title="Pricing follow-ups", **extra):
    return {
        "id": view_id,
        "title": title,
        "order": ["name", "company", "notes"],
        "filters": {
            "status": "all",
            "flt": ["notes|contains|pricing", "notes|not_empty|1"],
        },
        "search": "",
        "ordering": "-captured_at",
        **extra,
    }


class LeadsSavedViewsPreferencesTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(email="views@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="Views WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, role="member", is_active=True
        )
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/workspaces/{self.workspace.id}/me/ui-preferences/"

    def _patch(self, listings, client=None, url=None):
        return (client or self.client).patch(
            url or self.url, {"ui_preferences": {"listings": listings}}, format="json"
        )

    def _listings(self, client=None, url=None):
        resp = (client or self.client).get(url or self.url)
        self.assertEqual(resp.status_code, 200, resp.data)
        return resp.data["ui_preferences"].get("listings", {})

    def test_save_rename_and_delete_a_view_round_trip_with_its_filters(self):
        resp = self._patch({"leads": {"views": [_view()], "activeViewId": "v1"}})
        self.assertEqual(resp.status_code, 200, resp.data)
        saved = self._listings()["leads"]
        self.assertEqual(saved["activeViewId"], "v1")
        self.assertEqual(
            saved["views"][0]["filters"]["flt"],
            ["notes|contains|pricing", "notes|not_empty|1"],
        )

        # Rename
        renamed = _view(title="Hot pricing")
        self.assertEqual(self._patch({"leads": {"views": [renamed]}}).status_code, 200)
        self.assertEqual(self._listings()["leads"]["views"][0]["title"], "Hot pricing")

        # Delete (the client sends the remaining list)
        resp = self._patch({"leads": {"views": [], "activeViewId": "__default__"}})
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(self._listings()["leads"]["views"], [])

    def test_events_and_olai_views_are_stored_separately(self):
        self._patch({"leads": {"views": [_view("events-1", "Events view")]}})
        self._patch({"olai_leads": {"views": [_view("olai-1", "Olai view")]}})

        listings = self._listings()
        self.assertEqual([v["id"] for v in listings["leads"]["views"]], ["events-1"])
        self.assertEqual([v["id"] for v in listings["olai_leads"]["views"]], ["olai-1"])

        # Deleting in Olai leaves Events alone.
        self._patch({"olai_leads": {"views": []}})
        listings = self._listings()
        self.assertEqual(listings["olai_leads"]["views"], [])
        self.assertEqual([v["id"] for v in listings["leads"]["views"]], ["events-1"])

    def test_olai_views_are_validated_like_events_views(self):
        bad = {"id": "x", "title": "No order"}
        resp = self._patch({"olai_leads": {"views": [bad]}})
        self.assertEqual(resp.status_code, 400)
        self.assertIn("listings.olai_leads.views[0].order", resp.data["error"])

        resp = self._patch({"olai_leads": {"views": [_view(filters="nope")]}})
        self.assertEqual(resp.status_code, 400)
        self.assertIn("listings.olai_leads.views[0].filters", resp.data["error"])

        too_many = [_view(f"v{i}") for i in range(51)]
        self.assertEqual(self._patch({"olai_leads": {"views": too_many}}).status_code, 400)

    def test_views_are_private_to_each_member(self):
        self._patch({"leads": {"views": [_view()]}})

        colleague = User.objects.create_user(email="colleague@test.com", password="secret123")
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=colleague, role="member", is_active=True
        )
        other = APIClient()
        other.force_authenticate(user=colleague)
        self.assertNotIn("leads", self._listings(client=other))

    def test_views_are_scoped_to_the_workspace(self):
        self._patch({"leads": {"views": [_view()]}})

        second = Workspace.objects.create(name="Second WS")
        WorkspaceMembership.objects.create(
            workspace=second, user=self.user, role="member", is_active=True
        )
        second_url = f"/api/v1/workspaces/{second.id}/me/ui-preferences/"
        self.assertNotIn("leads", self._listings(url=second_url))

    def test_non_members_cannot_read_or_write_views(self):
        stranger_ws = Workspace.objects.create(name="Stranger WS")
        url = f"/api/v1/workspaces/{stranger_ws.id}/me/ui-preferences/"
        self.assertEqual(self.client.get(url).status_code, 403)
        self.assertEqual(self._patch({"leads": {"views": [_view()]}}, url=url).status_code, 403)

        inactive_ws = Workspace.objects.create(name="Left WS")
        WorkspaceMembership.objects.create(
            workspace=inactive_ws, user=self.user, role="member", is_active=False
        )
        url = f"/api/v1/workspaces/{inactive_ws.id}/me/ui-preferences/"
        self.assertEqual(self.client.get(url).status_code, 403)
