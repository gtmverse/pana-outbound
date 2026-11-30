"""Tests for workspace lead assignee resolution."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.services.lead_assignee import resolve_workspace_assignee_user_id
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class ResolveWorkspaceAssigneeTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Assignee WS")
        self.assignee = User.objects.create_user(
            email="assignee@example.com",
            password="secret123",
        )
        self.membership = WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.assignee,
            role="sales_rep",
            is_active=True,
        )

    def test_resolve_user_id(self):
        resolved = resolve_workspace_assignee_user_id(
            self.workspace.id,
            self.assignee.id,
        )
        self.assertEqual(resolved, str(self.assignee.id))

    def test_resolve_membership_id(self):
        resolved = resolve_workspace_assignee_user_id(
            self.workspace.id,
            self.membership.id,
        )
        self.assertEqual(resolved, str(self.assignee.id))

    def test_unknown_id_returns_none(self):
        self.assertIsNone(
            resolve_workspace_assignee_user_id(
                self.workspace.id,
                "00000000-0000-0000-0000-000000000099",
            )
        )


class LeadCreateAssigneeApiTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email="admin@example.com",
            password="secret123",
        )
        self.assignee = User.objects.create_user(
            email="rep@example.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Create Assignee WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.admin,
            role="admin",
            is_active=True,
        )
        self.assignee_membership = WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.assignee,
            role="sales_rep",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.admin,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)
        self.url = f"/api/v1/{self.workspace.id}/leads/"

    def test_create_accepts_membership_id_as_assigned_to_id(self):
        response = self.client.post(
            self.url,
            {
                "email": "buyer@acme.com",
                "first_name": "Buyer",
                "last_name": "Lead",
                "company": "Acme",
                "event": str(self.event.id),
                "source": "manual",
                "assigned_to_id": str(self.assignee_membership.id),
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["assigned_to"]["id"], str(self.assignee.id))

    def test_create_accepts_user_id_as_assigned_to_id(self):
        response = self.client.post(
            self.url,
            {
                "email": "buyer2@acme.com",
                "first_name": "Buyer",
                "last_name": "Two",
                "company": "Acme",
                "event": str(self.event.id),
                "source": "manual",
                "assigned_to_id": str(self.assignee.id),
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["assigned_to"]["id"], str(self.assignee.id))
