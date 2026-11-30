"""
Expense category model for organizing expenses.
"""

import uuid
from django.db import models


class ExpenseCategory(models.Model):
    """Categories for organizing expenses."""
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='expense_categories'
    )
    
    name = models.CharField(max_length=100)
    description = models.TextField(blank=True)
    color = models.CharField(max_length=7, default='#6B7280')  # Hex color
    
    # Hierarchy support for subcategories
    parent = models.ForeignKey(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='subcategories'
    )
    
    is_active = models.BooleanField(default=True)
    is_default = models.BooleanField(
        default=False,
        help_text="True when this category was seeded as a platform default",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        db_table = 'expense_categories'
        ordering = ['name']
        verbose_name_plural = 'Expense Categories'
        constraints = [
            models.UniqueConstraint(
                fields=['workspace', 'name'],
                name='unique_category_per_workspace'
            )
        ]
    
    def __str__(self):
        return f"{self.name} ({self.workspace.name})"
