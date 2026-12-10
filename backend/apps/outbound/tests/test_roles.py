"""Workspace roles on outbound endpoints: admin, member, viewer."""

from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APIClient

from apps.outbound.tests.test_autopilot import AutopilotTestBase
from apps.roles.permissions_defaults import get_default_permissions_for_role, normalize_role
from apps.workspaces.models import WorkspaceMembership
from apps.workspaces.serializers.workspace_serializers import (
    InviteSerializer,
    WorkspaceMembershipAdminUpdateSerializer,
)
from common.permissions_service import check_permission, effective_role

User = get_user_model()


class RoleTestBase(AutopilotTestBase):
    def setUp(self):
        super().setUp()
        self.users = {"admin": self.user}
        for role in ("member", "viewer", "sales_rep", "finance"):
            user = User.objects.create_user(email=f"{role}@test.com", password="secret123")
            WorkspaceMembership.objects.create(workspace=self.workspace, user=user, role=role, is_active=True)
            self.users[role] = user

    def as_(self, role) -> APIClient:
        client = APIClient()
        client.force_authenticate(user=self.users[role])
        return client

    def url(self, path):
        return f"/api/v1/{self.workspace.id}/outbound/{path}"


class RolePresetTests(RoleTestBase):
    def test_legacy_roles_map_onto_new_ones(self):
        self.assertEqual(normalize_role("sales_rep"), "member")
        self.assertEqual(normalize_role("Event Manager"), "member")
        self.assertEqual(normalize_role("finance"), "viewer")
        self.assertEqual(normalize_role("something-custom"), "viewer")

    def test_viewer_reads_every_area_and_changes_none(self):
        perms = get_default_permissions_for_role("viewer")
        for area in ("segments", "prospects", "replies", "mailboxes", "billing", "members", "lead"):
            self.assertTrue(perms[area]["read"], area)
            self.assertFalse(any(perms[area][a] for a in ("create", "edit", "delete")), area)

    def test_member_has_no_admin_areas(self):
        for area in ("agent", "mailboxes", "billing", "members"):
            self.assertFalse(check_permission(self.users["member"], self.workspace.id, area, "edit"), area)
        self.assertTrue(check_permission(self.users["member"], self.workspace.id, "segments", "create"))
        self.assertFalse(check_permission(self.users["member"], self.workspace.id, "segments", "delete"))

    def test_owner_is_always_admin(self):
        self.workspace.owner = self.users["viewer"]
        self.workspace.save(update_fields=["owner"])
        membership = WorkspaceMembership.objects.select_related("workspace").get(user=self.users["viewer"])
        self.assertEqual(effective_role(membership), "admin")
        self.assertTrue(check_permission(self.users["viewer"], self.workspace.id, "billing", "edit"))


class OutboundEndpointRoleTests(RoleTestBase):
    def test_everyone_can_read(self):
        for role in ("admin", "member", "viewer", "finance"):
            client = self.as_(role)
            for path in ("campaigns/", "agents/live/", "replies/", "company-profile/", f"campaigns/{self.campaign.id}/"):
                self.assertEqual(client.get(self.url(path)).status_code, status.HTTP_200_OK, f"{role} {path}")

    def test_viewer_cannot_change_anything(self):
        client = self.as_("viewer")
        for method, path in (
            ("post", "agents/pause/"),
            ("post", f"campaigns/{self.campaign.id}/pause/"),
            ("post", "agent/command/"),
            ("post", "campaigns/auto-create/"),
            ("put", "company-profile/"),
            ("delete", f"campaigns/{self.campaign.id}/"),
        ):
            resp = getattr(client, method)(self.url(path), {}, format="json")
            self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN, f"{method} {path}")

    def test_member_runs_segments_but_cannot_delete_or_change_agent_settings(self):
        for role in ("member", "sales_rep"):
            client = self.as_(role)
            resp = client.post(self.url(f"campaigns/{self.campaign.id}/pause/"), {}, format="json")
            self.assertNotEqual(resp.status_code, status.HTTP_403_FORBIDDEN, role)
            self.assertEqual(
                client.delete(self.url(f"campaigns/{self.campaign.id}/")).status_code,
                status.HTTP_403_FORBIDDEN,
                role,
            )
            self.assertEqual(
                client.put(self.url("company-profile/"), {"name": "x"}, format="json").status_code,
                status.HTTP_403_FORBIDDEN,
                role,
            )

    def test_admin_can_change_agent_settings_and_delete(self):
        client = self.as_("admin")
        self.assertEqual(client.put(self.url("company-profile/"), {}, format="json").status_code, status.HTTP_200_OK)
        self.assertNotEqual(
            client.delete(self.url(f"campaigns/{self.campaign.id}/")).status_code, status.HTTP_403_FORBIDDEN
        )


class RoleValidationTests(RoleTestBase):
    def test_only_three_roles_can_be_assigned(self):
        ok = WorkspaceMembershipAdminUpdateSerializer(data={"role": "Member"})
        self.assertTrue(ok.is_valid(), ok.errors)
        self.assertEqual(ok.validated_data["role"], "member")
        self.assertFalse(WorkspaceMembershipAdminUpdateSerializer(data={"role": "sales_rep"}).is_valid())

    def test_invites_default_to_member(self):
        s = InviteSerializer(data={"email": "new@test.com", "workspace_id": str(self.workspace.id)})
        self.assertTrue(s.is_valid(), s.errors)
        self.assertEqual(s.validated_data["role"], "member")
        bad = InviteSerializer(data={"email": "x@test.com", "workspace_id": str(self.workspace.id), "role": "finance"})
        self.assertFalse(bad.is_valid())

    def test_roles_api_lists_admin_member_viewer(self):
        resp = self.as_("viewer").get(f"/api/v1/{self.workspace.id}/roles/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        rows = resp.data["results"] if isinstance(resp.data, dict) else resp.data
        self.assertEqual(sorted(r["name"] for r in rows), ["admin", "member", "viewer"])
        self.assertEqual({r["name"]: r["label"] for r in rows}["member"], "Member")
