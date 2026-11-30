"""
Centralized expense approval / rejection workflow.

Status changes must go through approve_expense() / reject_expense() — not PATCH.
Editing an approved expense automatically reverts it to draft via
revert_approved_expense_to_draft().
"""

from __future__ import annotations

from django.utils import timezone

from apps.expenses.models import Expense, ExpenseActivity
from apps.expenses.models.expense import ExpenseStatus
from common.permissions_service import check_permission


class ExpenseWorkflowError(Exception):
    """Business rule violation for expense status transitions."""

    def __init__(self, message: str, *, code: str = 'workflow_error'):
        super().__init__(message)
        self.message = message
        self.code = code


class ExpensePermissionError(ExpenseWorkflowError):
    def __init__(self, message: str = 'You do not have permission to approve or reject expenses.'):
        super().__init__(message, code='permission_denied')


def can_approve_or_reject_expense(user, workspace_id: str) -> bool:
    """Approve/reject requires expense.edit (mirrors frontend canEdit for review)."""
    return check_permission(user, workspace_id, 'expense', 'edit')


def _require_approve_permission(user, workspace_id: str) -> None:
    if not can_approve_or_reject_expense(user, workspace_id):
        raise ExpensePermissionError()


def _log_status_change(expense, user, *, old_status: str, new_status: str, details: str | None = None) -> None:
    ExpenseActivity.objects.create(
        expense=expense,
        user=user,
        action='status_changed',
        details=details or f'Status changed from {old_status} to {new_status}',
        changes={'status': {'old': old_status, 'new': new_status}},
    )


def _emit_status_notification(expense, *, workspace_id: str, actor, new_status: str) -> None:
    try:
        from apps.notifications.emitters import emit_notification_event

        emit_notification_event(
            workspace_id=workspace_id,
            event_type='expense.status_changed',
            payload={
                'expense_id': str(expense.id),
                'expense_title': expense.name or '',
                'new_status': new_status,
                'actor_id': str(actor.id),
                'target_url': f'/events/{workspace_id}/expenses/{expense.id}',
            },
        )
    except Exception:
        pass


def approve_expense(expense: Expense, *, actor) -> Expense:
    """Approve an expense. Raises ExpenseWorkflowError on rule violations."""
    workspace_id = str(expense.workspace_id)
    _require_approve_permission(actor, workspace_id)

    if expense.status == ExpenseStatus.APPROVED:
        raise ExpenseWorkflowError('Expense is already approved', code='already_approved')

    if expense.status not in (ExpenseStatus.DRAFT, ExpenseStatus.PENDING, ExpenseStatus.REJECTED):
        raise ExpenseWorkflowError(
            'Only draft, pending, or rejected expenses can be approved.',
            code='invalid_status',
        )

    old_status = expense.status
    expense.status = ExpenseStatus.APPROVED
    expense.approved_by = actor
    expense.approved_at = timezone.now()
    expense.rejection_reason = ''
    expense.save(
        update_fields=[
            'status',
            'approved_by',
            'approved_at',
            'rejection_reason',
            'updated_at',
        ]
    )

    _log_status_change(expense, actor, old_status=old_status, new_status='approved')
    _emit_status_notification(
        expense,
        workspace_id=workspace_id,
        actor=actor,
        new_status='approved',
    )
    return expense


def reject_expense(expense: Expense, *, actor, reason: str = '') -> Expense:
    """Reject an expense. Raises ExpenseWorkflowError on rule violations."""
    workspace_id = str(expense.workspace_id)
    _require_approve_permission(actor, workspace_id)

    if expense.status not in (ExpenseStatus.DRAFT, ExpenseStatus.PENDING):
        raise ExpenseWorkflowError(
            'Only draft or pending expenses can be rejected.',
            code='invalid_status',
        )

    old_status = expense.status
    reason = (reason or '').strip()
    expense.status = ExpenseStatus.REJECTED
    expense.rejection_reason = reason
    expense.approved_by = None
    expense.approved_at = None
    expense.save(
        update_fields=[
            'status',
            'rejection_reason',
            'approved_by',
            'approved_at',
            'updated_at',
        ]
    )

    _log_status_change(expense, actor, old_status=old_status, new_status='rejected')
    _emit_status_notification(
        expense,
        workspace_id=workspace_id,
        actor=actor,
        new_status='rejected',
    )
    return expense


def revert_approved_expense_to_draft(expense: Expense, *, actor) -> Expense:
    """
    After an approved expense is edited, move it back to draft so it must be
    re-approved. Clears approval metadata and drops it from budget spent totals
    (via post_save budget signals).
    """
    if expense.status != ExpenseStatus.APPROVED:
        return expense

    workspace_id = str(expense.workspace_id)
    old_status = expense.status
    expense.status = ExpenseStatus.DRAFT
    expense.approved_by = None
    expense.approved_at = None
    expense.rejection_reason = ''
    expense.save(
        update_fields=[
            'status',
            'approved_by',
            'approved_at',
            'rejection_reason',
            'updated_at',
        ]
    )

    _log_status_change(
        expense,
        actor,
        old_status=old_status,
        new_status='draft',
        details='Expense edited after approval; returned to draft for re-approval',
    )
    _emit_status_notification(
        expense,
        workspace_id=workspace_id,
        actor=actor,
        new_status='draft',
    )
    return expense
