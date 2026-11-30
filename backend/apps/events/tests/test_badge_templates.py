from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import BadgeTemplate
from apps.events.models.event import Event
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class BadgeTemplateApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="badges@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="Badge WS")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.user, role="admin", is_active=True)
        self.other_ws = Workspace.objects.create(name="Other WS")
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.base = f"/api/v1/{self.workspace.id}/events/badge-templates/"

    def test_create_cleans_design_and_lists_it(self):
        resp = self.client.post(
            self.base,
            {"name": "  Dark  gala ", "design": {"preset": "midnight", "accent": "#FF0066", "evil": 1, "print": {"size": "4x6"}}},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED, resp.data)
        self.assertEqual(resp.data["name"], "Dark gala")
        self.assertEqual(resp.data["design"], {"version": 1, "preset": "midnight", "accent": "#ff0066", "print": {"size": "4x6"}})
        listed = self.client.get(self.base)
        self.assertEqual([row["name"] for row in listed.data], ["Dark gala"])

    def test_name_is_required(self):
        resp = self.client.post(self.base, {"name": "   ", "design": {}}, format="json")
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_rename_and_delete(self):
        tpl = BadgeTemplate.objects.create(workspace=self.workspace, name="Old", design={"preset": "bold"})
        resp = self.client.patch(f"{self.base}{tpl.id}/", {"name": "New"}, format="json")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["name"], "New")
        self.assertEqual(self.client.delete(f"{self.base}{tpl.id}/").status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(BadgeTemplate.objects.filter(id=tpl.id).exists())

    def test_other_workspace_templates_are_invisible(self):
        foreign = BadgeTemplate.objects.create(workspace=self.other_ws, name="Theirs", design={})
        self.assertEqual(self.client.get(self.base).data, [])
        self.assertEqual(self.client.get(f"{self.base}{foreign.id}/").status_code, status.HTTP_404_NOT_FOUND)

    def test_event_patch_returns_saved_badge_design(self):
        event = Event.objects.create(workspace=self.workspace, name="Summit", owner=self.user)
        resp = self.client.patch(
            f"/api/v1/{self.workspace.id}/events/{event.id}/",
            {"badge_design": {"preset": "minimal", "print": {"size": "a6"}}},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK, resp.data)
        self.assertEqual(resp.data["badge_design"], {"version": 1, "preset": "minimal", "print": {"size": "a6"}})
