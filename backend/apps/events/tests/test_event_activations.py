"""Tests for event activations and touchpoint types."""

from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.events.models.activation import EventActivation
from apps.events.models.touchpoint_type import TouchpointType
from apps.events.services.default_touchpoint_types import ensure_default_touchpoint_types
from apps.expenses.models import Expense
from apps.expenses.models.expense import ExpenseStatus
from apps.qr.models import QRCode, QRType
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class TouchpointTypeSeedTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Activation WS")

    def test_ensure_defaults_is_idempotent(self):
        first = ensure_default_touchpoint_types(self.workspace)
        second = ensure_default_touchpoint_types(self.workspace)
        self.assertGreaterEqual(len(first), 10)
        self.assertEqual(len(first), len(second))
        self.assertEqual(
            TouchpointType.objects.filter(workspace=self.workspace).count(),
            len(first),
        )
        self.assertTrue(
            TouchpointType.objects.filter(
                workspace=self.workspace, name="Booth", is_default=True
            ).exists()
        )


class EventActivationApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="activations@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Activation API WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
        )
        ensure_default_touchpoint_types(self.workspace)
        self.booth_type = TouchpointType.objects.get(
            workspace=self.workspace, name="Booth"
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.base = f"/api/v1/{self.workspace.id}"

    def test_list_touchpoint_types_seeds_defaults(self):
        resp = self.client.get(f"{self.base}/touchpoint-types/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        names = {row["name"] for row in resp.data}
        self.assertIn("Booth", names)
        self.assertIn("Demo Room", names)

    def test_create_custom_touchpoint_type(self):
        resp = self.client.post(
            f"{self.base}/touchpoint-types/",
            {"name": "Photo Booth", "color": "#111111"},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertFalse(resp.data["is_default"])
        self.assertEqual(resp.data["name"], "Photo Booth")

    def test_create_activation_with_budget(self):
        resp = self.client.post(
            f"{self.base}/events/{self.event.id}/activations/",
            {
                "touchpoint_type": str(self.booth_type.id),
                "name": "Main Booth",
                "allocated_budget": "40000.00",
                "location": "Hall B",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data["name"], "Main Booth")
        self.assertEqual(Decimal(resp.data["allocated_budget"]), Decimal("40000.00"))
        self.assertIn("metrics", resp.data)

    def test_activation_spend_rollup(self):
        activation = EventActivation.objects.create(
            event=self.event,
            touchpoint_type=self.booth_type,
            name="Main Booth",
            allocated_budget=Decimal("40000"),
        )
        Expense.objects.create(
            workspace=self.workspace,
            event=self.event,
            activation=activation,
            name="Booth build",
            amount=Decimal("15000"),
            currency="USD",
            amount_base=Decimal("15000"),
            status=ExpenseStatus.APPROVED,
            created_by=self.user,
        )
        Expense.objects.create(
            workspace=self.workspace,
            event=self.event,
            activation=activation,
            name="Draft spend",
            amount=Decimal("5000"),
            currency="USD",
            status=ExpenseStatus.DRAFT,
            created_by=self.user,
        )
        QRCode.objects.create(
            event=self.event,
            activation=activation,
            type=QRType.BOOTH,
            label="Booth QR",
            destination="https://example.com",
        )

        resp = self.client.get(
            f"{self.base}/events/{self.event.id}/activations/{activation.id}/"
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        metrics = resp.data["metrics"]
        self.assertEqual(metrics["total_spent"], 15000.0)
        self.assertEqual(metrics["remaining_budget"], 25000.0)
        self.assertEqual(metrics["qr_count"], 1)
        self.assertEqual(metrics["expense_count"], 2)

    def test_cannot_delete_default_touchpoint_type(self):
        resp = self.client.delete(
            f"{self.base}/touchpoint-types/{self.booth_type.id}/"
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
