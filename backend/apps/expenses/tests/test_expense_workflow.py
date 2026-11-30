"""Tests for expense approval workflow (Gap 1)."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.expenses.models import Expense
from apps.expenses.models.expense import ExpenseStatus
from apps.expenses.services.expense_workflow_service import (
    ExpensePermissionError,
    ExpenseWorkflowError,
    approve_expense,
    reject_expense,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


def _mute_expense_notifications(test_case):
    patcher = patch('apps.notifications.emitters.emit_notification_event')
    test_case.mock_emit_notification = patcher.start()
    test_case.addCleanup(patcher.stop)


class ExpenseWorkflowServiceTests(TestCase):
    def setUp(self):
        _mute_expense_notifications(self)
        self.admin = User.objects.create_user(
            email='admin@example.com',
            password='testpass123',
        )
        self.viewer = User.objects.create_user(
            email='viewer@example.com',
            password='testpass123',
        )
        self.workspace = Workspace.objects.create(name='Test Workspace')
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
        self.expense = Expense.objects.create(
            workspace=self.workspace,
            name='Team lunch',
            amount='120.00',
            currency='USD',
            status=ExpenseStatus.PENDING,
            created_by=self.viewer,
        )

    def test_admin_can_approve_pending_expense(self):
        approve_expense(self.expense, actor=self.admin)
        self.expense.refresh_from_db()
        self.assertEqual(self.expense.status, ExpenseStatus.APPROVED)
        self.assertEqual(self.expense.approved_by_id, self.admin.id)
        self.assertIsNotNone(self.expense.approved_at)

    def test_viewer_cannot_approve(self):
        with self.assertRaises(ExpensePermissionError):
            approve_expense(self.expense, actor=self.viewer)

    def test_cannot_approve_already_approved(self):
        self.expense.status = ExpenseStatus.APPROVED
        self.expense.save(update_fields=['status'])
        with self.assertRaises(ExpenseWorkflowError) as ctx:
            approve_expense(self.expense, actor=self.admin)
        self.assertEqual(ctx.exception.code, 'already_approved')

    def test_admin_can_reject_pending_expense(self):
        reject_expense(self.expense, actor=self.admin, reason='Missing receipt')
        self.expense.refresh_from_db()
        self.assertEqual(self.expense.status, ExpenseStatus.REJECTED)
        self.assertEqual(self.expense.rejection_reason, 'Missing receipt')

    def test_cannot_reject_approved_expense(self):
        self.expense.status = ExpenseStatus.APPROVED
        self.expense.save(update_fields=['status'])
        with self.assertRaises(ExpenseWorkflowError) as ctx:
            reject_expense(self.expense, actor=self.admin)
        self.assertEqual(ctx.exception.code, 'invalid_status')


class ExpenseStatusApiTests(TestCase):
    def setUp(self):
        _mute_expense_notifications(self)
        self.admin = User.objects.create_user(
            email='admin@example.com',
            password='testpass123',
        )
        self.viewer = User.objects.create_user(
            email='viewer@example.com',
            password='testpass123',
        )
        self.workspace = Workspace.objects.create(name='Test Workspace')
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
        self.expense = Expense.objects.create(
            workspace=self.workspace,
            name='Conference ticket',
            amount='500.00',
            currency='USD',
            status=ExpenseStatus.PENDING,
            created_by=self.viewer,
        )
        self.client = APIClient()
        self.base = f'/api/v1/{self.workspace.id}/expenses/items/{self.expense.id}/'

    def test_patch_cannot_set_status_approved(self):
        self.client.force_authenticate(user=self.admin)
        response = self.client.patch(
            self.base,
            {'status': ExpenseStatus.APPROVED},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.expense.refresh_from_db()
        self.assertEqual(self.expense.status, ExpenseStatus.PENDING)

    def test_approve_endpoint_requires_permission(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.post(f'{self.base}approve/')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.expense.refresh_from_db()
        self.assertEqual(self.expense.status, ExpenseStatus.PENDING)

    def test_approve_endpoint_works_for_admin(self):
        self.client.force_authenticate(user=self.admin)
        response = self.client.post(f'{self.base}approve/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.expense.refresh_from_db()
        self.assertEqual(self.expense.status, ExpenseStatus.APPROVED)

    def test_patch_approved_expense_reverts_to_draft(self):
        self.expense.status = ExpenseStatus.APPROVED
        self.expense.approved_by = self.admin
        self.expense.save(update_fields=['status', 'approved_by'])
        self.client.force_authenticate(user=self.admin)

        response = self.client.patch(
            self.base,
            {'name': 'Conference ticket (revised)'},
            format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['status'], ExpenseStatus.DRAFT)
        self.expense.refresh_from_db()
        self.assertEqual(self.expense.status, ExpenseStatus.DRAFT)
        self.assertEqual(self.expense.name, 'Conference ticket (revised)')
        self.assertIsNone(self.expense.approved_by_id)
        self.assertIsNone(self.expense.approved_at)

    def test_approved_expense_can_be_reapproved_after_edit(self):
        self.expense.status = ExpenseStatus.APPROVED
        self.expense.approved_by = self.admin
        self.expense.save(update_fields=['status', 'approved_by'])
        self.client.force_authenticate(user=self.admin)

        patch = self.client.patch(
            self.base,
            {'amount': '550.00'},
            format='json',
        )
        self.assertEqual(patch.status_code, status.HTTP_200_OK)
        self.assertEqual(patch.data['status'], ExpenseStatus.DRAFT)

        approve = self.client.post(f'{self.base}approve/')
        self.assertEqual(approve.status_code, status.HTTP_200_OK)
        self.expense.refresh_from_db()
        self.assertEqual(self.expense.status, ExpenseStatus.APPROVED)
        self.assertEqual(self.expense.approved_by_id, self.admin.id)
