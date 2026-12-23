"""API tests for demo module RBAC."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.leads.models.booking import DemoBooking
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class DemoModulePermissionApiTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email='demo-admin@example.com',
            password='testpass123',
        )
        self.viewer = User.objects.create_user(
            email='demo-viewer@example.com',
            password='testpass123',
        )
        self.sales_rep = User.objects.create_user(
            email='demo-rep@example.com',
            password='testpass123',
        )
        self.workspace = Workspace.objects.create(name='Demo RBAC Workspace')
        for user, role in (
            (self.admin, 'admin'),
            (self.viewer, 'viewer'),
            (self.sales_rep, 'sales_rep'),
        ):
            WorkspaceMembership.objects.create(
                workspace=self.workspace,
                user=user,
                role=role,
                is_active=True,
            )

        now = timezone.now()
        self.booking = DemoBooking.objects.create(
            workspace=self.workspace,
            lead_name='Prospect',
            lead_email='prospect@example.com',
            start_time=now + timedelta(days=1),
            end_time=now + timedelta(days=1, hours=1),
            source='manual',
            status='scheduled',
        )
        self.client = APIClient()
        self.list_url = '/api/v1/demo-bookings/'
        self.wid = str(self.workspace.id)

    def test_viewer_can_list_demo_bookings(self):
        # Viewers can read everything but change nothing.
        self.client.force_authenticate(user=self.viewer)
        response = self.client.get(self.list_url, {'workspace_id': self.wid})
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_sales_rep_can_list_demo_bookings(self):
        self.client.force_authenticate(user=self.sales_rep)
        response = self.client.get(self.list_url, {'workspace_id': self.wid})
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_sales_rep_cannot_delete_demo_booking(self):
        self.client.force_authenticate(user=self.sales_rep)
        response = self.client.delete(
            f'{self.list_url}{self.booking.id}/delete/',
            {'workspace_id': self.wid},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(
            DemoBooking.objects.filter(id=self.booking.id).exists(),
        )

    def test_admin_can_delete_demo_booking(self):
        self.client.force_authenticate(user=self.admin)
        response = self.client.delete(
            f'{self.list_url}{self.booking.id}/delete/',
            {'workspace_id': self.wid},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(
            DemoBooking.objects.filter(id=self.booking.id).exists(),
        )
