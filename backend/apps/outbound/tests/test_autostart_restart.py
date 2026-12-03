from unittest import mock

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.outbound.models import AutostartJob
from apps.workspaces.models import Workspace, WorkspaceMembership


class AutostartRestartTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(email="owner@test.com", password="secret123")
        self.ws = Workspace.objects.create(name="WS", slug="ws-restart")
        WorkspaceMembership.objects.create(workspace=self.ws, user=self.user, role="admin", is_active=True)
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.url = f"/api/v1/{self.ws.id}/outbound/autostart/"
        patcher = mock.patch("apps.outbound.api.views.block_reason", return_value="")
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_bare_restart_reuses_previous_website(self):
        AutostartJob.objects.create(workspace=self.ws, website_url="https://example.com", status=AutostartJob.Status.FAILED)
        with mock.patch("apps.outbound.services.autostart.start") as start:
            start.side_effect = lambda *a, **k: AutostartJob.objects.create(workspace=self.ws, website_url=k["website_url"])
            resp = self.client.post(self.url, {"restart": True}, format="json")
        self.assertEqual(resp.status_code, 202, resp.content)
        self.assertEqual(start.call_args.kwargs["website_url"], "https://example.com")

    def test_bare_restart_reuses_previous_description(self):
        AutostartJob.objects.create(workspace=self.ws, description="We sell payroll software to restaurants.", status=AutostartJob.Status.FAILED)
        with mock.patch("apps.outbound.services.autostart.start") as start:
            start.side_effect = lambda *a, **k: AutostartJob.objects.create(workspace=self.ws, description=k["description"])
            resp = self.client.post(self.url, {"restart": True}, format="json")
        self.assertEqual(resp.status_code, 202, resp.content)
        self.assertEqual(start.call_args.kwargs["description"], "We sell payroll software to restaurants.")

    def test_bare_restart_without_history_is_rejected(self):
        resp = self.client.post(self.url, {"restart": True}, format="json")
        self.assertEqual(resp.status_code, 400)

    def test_plain_post_still_requires_input(self):
        resp = self.client.post(self.url, {}, format="json")
        self.assertEqual(resp.status_code, 400)
