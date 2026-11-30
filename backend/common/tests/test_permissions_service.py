"""Tests for backend RBAC permission service."""

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.workspaces.models import Workspace, WorkspaceMembership
from common.permissions_service import check_permission, require_permission
from rest_framework.exceptions import PermissionDenied

User = get_user_model()


class PermissionsServiceTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email='admin@example.com',
            password='testpass123',
        )
        self.viewer = User.objects.create_user(
            email='viewer@example.com',
            password='testpass123',
        )
        self.sales_rep = User.objects.create_user(
            email='sales@example.com',
            password='testpass123',
        )
        self.workspace = Workspace.objects.create(name='RBAC Workspace')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.admin,
            role='admin',
            is_active=True,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.viewer,
            role='viewer',
            is_active=True,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.sales_rep,
            role='sales_rep',
            is_active=True,
        )
        self.ws_id = str(self.workspace.id)

    def test_admin_can_delete_leads(self):
        self.assertTrue(
            check_permission(self.admin, self.ws_id, 'lead', 'delete')
        )

    def test_viewer_cannot_delete_leads(self):
        self.assertFalse(
            check_permission(self.viewer, self.ws_id, 'lead', 'delete')
        )

    def test_sales_rep_can_read_create_edit_leads_not_delete(self):
        self.assertTrue(
            check_permission(self.sales_rep, self.ws_id, 'lead', 'read')
        )
        self.assertTrue(
            check_permission(self.sales_rep, self.ws_id, 'lead', 'create')
        )
        self.assertTrue(
            check_permission(self.sales_rep, self.ws_id, 'lead', 'edit')
        )
        self.assertFalse(
            check_permission(self.sales_rep, self.ws_id, 'lead', 'delete')
        )

    def test_sales_rep_can_create_edit_event_scoped_leads(self):
        from common.permissions_service import check_scoped_permission

        self.assertTrue(
            check_scoped_permission(
                self.sales_rep, self.ws_id, 'leads', 'create'
            )
        )
        self.assertTrue(
            check_scoped_permission(
                self.sales_rep, self.ws_id, 'leads', 'edit'
            )
        )
        self.assertFalse(
            check_scoped_permission(
                self.sales_rep, self.ws_id, 'leads', 'delete'
            )
        )

    def test_sales_rep_can_read_create_event_scoped_expenses(self):
        from common.permissions_service import check_scoped_permission

        self.assertTrue(
            check_scoped_permission(
                self.sales_rep, self.ws_id, 'expenses', 'read'
            )
        )
        self.assertTrue(
            check_scoped_permission(
                self.sales_rep, self.ws_id, 'expenses', 'create'
            )
        )
        self.assertFalse(
            check_scoped_permission(
                self.sales_rep, self.ws_id, 'expenses', 'edit'
            )
        )

    def test_event_manager_can_create_budgets(self):
        event_manager = User.objects.create_user(
            email='em@example.com',
            password='testpass123',
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=event_manager,
            role='event_manager',
            is_active=True,
        )
        self.assertTrue(
            check_permission(event_manager, self.ws_id, 'budget', 'create')
        )
        self.assertTrue(
            check_permission(event_manager, self.ws_id, 'budget', 'edit')
        )

    def test_require_permission_raises_for_viewer_delete(self):
        with self.assertRaises(PermissionDenied):
            require_permission(self.viewer, self.ws_id, 'lead', 'delete')
