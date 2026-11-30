"""
Budget model for event budget allocation and tracking.
"""

import uuid
from django.db import models
from django.conf import settings
from decimal import Decimal


class Budget(models.Model):
    """Event budget allocation and tracking."""
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='budgets'
    )
    event = models.OneToOneField(
        'events.Event',
        on_delete=models.CASCADE,
        related_name='budget'
    )
    
    # Budget identity
    title = models.CharField(
        max_length=255,
        blank=True,
        help_text='Optional label for this budget'
    )
    description = models.TextField(
        blank=True,
        help_text='Optional notes or description for this budget'
    )

    # Budget allocation
    total_budget = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        help_text='Total allocated budget'
    )
    currency = models.CharField(max_length=3, default='USD')
    total_budget_base = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
        help_text='Total budget converted to workspace base currency at save time',
    )
    exchange_rate = models.DecimalField(
        max_digits=18,
        decimal_places=8,
        null=True,
        blank=True,
        help_text='Rate used: currency → base_currency_at_save',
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
        help_text='Workspace base currency at the time this budget was saved',
    )
    
    # Category breakdown (JSON: {"<expense_category_uuid>": 5000, ...})
    category_allocations = models.JSONField(
        default=dict,
        blank=True,
        help_text='Budget allocation by expense category id (UUID keys)',
    )
    
    # Tracking fields (calculated from expenses)
    total_spent = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('0.00'),
        help_text='Total approved expenses'
    )
    total_committed = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('0.00'),
        help_text='Total pending expenses'
    )
    has_unconverted = models.BooleanField(
        default=False,
        help_text='True when event has expenses missing amount_base conversion',
    )
    
    # Metadata
    notes = models.TextField(blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='budgets_created'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        db_table = 'budgets'
        ordering = ['-created_at']
    
    def __str__(self):
        return self.title or f"Budget for {self.event.name}"
    
    @property
    def effective_budget_base(self):
        """Budget total in base currency for rollups (locked at save)."""
        if self.total_budget_base is not None:
            return self.total_budget_base
        return self.total_budget

    @property
    def remaining_budget(self):
        """Calculate remaining budget."""
        return self.effective_budget_base - self.total_spent

    @property
    def budget_utilization(self):
        """Calculate budget utilization percentage."""
        base = self.effective_budget_base
        if base == 0:
            return 0
        return (self.total_spent / base) * 100
