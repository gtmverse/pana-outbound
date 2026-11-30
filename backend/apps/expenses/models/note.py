import uuid

from django.conf import settings
from django.db import models


class ExpenseNote(models.Model):
    """Chat-style internal notes on an expense."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    expense = models.ForeignKey(
        "expenses.Expense",
        on_delete=models.CASCADE,
        related_name="expense_notes",
    )
    body = models.TextField(blank=True, default="")
    mentioned_user_ids = models.JSONField(
        default=list,
        blank=True,
        help_text="Workspace member user UUIDs mentioned in this note.",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="expense_notes_created",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "expense_notes"
        ordering = ["created_at"]
        indexes = [
            models.Index(fields=["expense", "created_at"]),
        ]

    def __str__(self):
        return f"Note on expense {self.expense_id}"


class BudgetNote(models.Model):
    """Chat-style internal notes on a budget."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    budget = models.ForeignKey(
        "expenses.Budget",
        on_delete=models.CASCADE,
        related_name="budget_notes",
    )
    body = models.TextField(blank=True, default="")
    mentioned_user_ids = models.JSONField(
        default=list,
        blank=True,
        help_text="Workspace member user UUIDs mentioned in this note.",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="budget_notes_created",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "budget_notes"
        ordering = ["created_at"]
        indexes = [
            models.Index(fields=["budget", "created_at"]),
        ]

    def __str__(self):
        return f"Note on budget {self.budget_id}"
