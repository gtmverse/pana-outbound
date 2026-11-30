"""
Expense model - lean version for event budget tracking.
"""

import uuid
from django.db import models
from django.conf import settings


class ExpenseStatus(models.TextChoices):
    DRAFT = 'draft', 'Draft'
    PENDING = 'pending', 'Pending Approval'
    APPROVED = 'approved', 'Approved'
    REJECTED = 'rejected', 'Rejected'


class Expense(models.Model):
    """Lean expense tracking tied to event budgets."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='expenses'
    )
    event = models.ForeignKey(
        'events.Event',
        on_delete=models.CASCADE,
        related_name='expenses',
        null=True,
        blank=True,
        help_text='Event this expense belongs to (optional)'
    )
    activation = models.ForeignKey(
        'events.EventActivation',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='expenses',
        help_text='Optional event activation this expense is attributed to',
    )

    # Invoices: one expense can have multiple uploaded invoices (see Invoice.expense FK).

    # Core fields
    name = models.CharField(max_length=255, help_text='What was this expense for?')
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, default='USD')
    amount_base = models.DecimalField(
        max_digits=15,
        decimal_places=2,
        null=True,
        blank=True,
        help_text='Amount converted to workspace base currency at save time',
    )
    exchange_rate = models.DecimalField(
        max_digits=18,
        decimal_places=8,
        null=True,
        blank=True,
        help_text='Rate used: expense.currency → base_currency_at_save',
    )
    rate_date = models.DateField(
        null=True,
        blank=True,
        help_text='Date the exchange rate was fetched or set',
    )
    base_currency_at_save = models.CharField(
        max_length=3,
        null=True,
        blank=True,
        help_text='Workspace base currency at the time this expense was saved',
    )
    manual_exchange_rate = models.BooleanField(
        default=False,
        help_text='True if user manually set the rate rather than using auto-fetch',
    )
    description = models.TextField(blank=True, help_text='Additional notes')

    spent_from = models.DateField(null=True, blank=True, help_text='Start date of expense period')
    spent_to = models.DateField(null=True, blank=True, help_text='End date of expense period')

    category = models.ForeignKey(
        'expenses.ExpenseCategory',
        on_delete=models.PROTECT,
        related_name='expenses',
        null=True,
        blank=True,
    )

    # Tax fields
    taxes = models.JSONField(default=list, blank=True, help_text='List of tax objects: [{"name": String, "rate": Float, "amount": Float}]')
    tax_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    # Approval workflow
    status = models.CharField(
        max_length=20,
        choices=ExpenseStatus.choices,
        default=ExpenseStatus.DRAFT
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='expenses_approved'
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    rejection_reason = models.TextField(blank=True)

    # Metadata
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='expenses_created'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'expenses'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['workspace', 'event']),
            models.Index(fields=['workspace', 'status']),
        ]

    def __str__(self):
        return f"{self.name} - {self.amount} {self.currency}"


class ExpenseItem(models.Model):
    """Line items for an expense, allowing split categories and amounts."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    expense = models.ForeignKey(
        Expense,
        on_delete=models.CASCADE,
        related_name='items'
    )
    category = models.ForeignKey(
        'expenses.ExpenseCategory',
        on_delete=models.PROTECT,
        related_name='expense_items',
        null=True,
        blank=True,
    )
    name = models.CharField(max_length=255, blank=True, help_text='Item name/description')
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    description = models.TextField(blank=True)

    # Tax fields
    taxes = models.JSONField(default=list, blank=True)
    tax_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'expense_items'
        ordering = ['created_at']

    def __str__(self):
        return f"{self.name or 'Item'} - {self.amount}"
