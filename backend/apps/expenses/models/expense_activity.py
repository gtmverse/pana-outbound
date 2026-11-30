"""
Activity log for expense changes.
"""

import uuid
from django.db import models
from django.conf import settings


class ExpenseActivity(models.Model):
    """Records every meaningful change to an expense for the audit timeline."""

    ACTION_CHOICES = [
        ('expense_created',  'Expense Created'),
        ('expense_updated',  'Expense Updated'),
        ('status_changed',   'Status Changed'),
        ('invoice_added',    'Invoice Added'),
        ('invoice_removed',  'Invoice Removed'),
        ('item_added',       'Item Added'),
        ('item_removed',     'Item Removed'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    expense = models.ForeignKey(
        'expenses.Expense',
        on_delete=models.CASCADE,
        related_name='activities',
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='expense_activities',
    )
    action = models.CharField(max_length=50, choices=ACTION_CHOICES)
    details = models.TextField(blank=True)
    # {"field_name": {"old": ..., "new": ...}}
    changes = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'expense_activities'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['expense', 'created_at']),
        ]

    def __str__(self):
        return f"{self.action} on {self.expense_id} at {self.created_at}"
