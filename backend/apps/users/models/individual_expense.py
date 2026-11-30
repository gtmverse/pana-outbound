import uuid

from django.conf import settings
from django.db import models


class IndividualExpense(models.Model):
    """Personal expense owned by one workspace member. Not a workspace budget expense."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="individual_expenses",
    )
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="individual_expenses",
    )
    title = models.CharField(max_length=200)
    spent_on = models.DateField()
    currency = models.CharField(max_length=3, default="USD")
    category = models.CharField(max_length=80, blank=True)
    notes = models.TextField(blank=True)
    bill_file_url = models.URLField(max_length=2000, blank=True)
    bill_file_name = models.CharField(max_length=255, blank=True)
    bill_content_type = models.CharField(max_length=120, blank=True)
    amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "individual_expenses"
        ordering = ["-spent_on", "-created_at"]
        indexes = [
            models.Index(
                fields=["workspace", "owner", "spent_on"],
                name="individual_exp_owner_spent_idx",
            ),
        ]

    def __str__(self):
        return self.title


class IndividualExpenseLineItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    expense = models.ForeignKey(
        IndividualExpense,
        on_delete=models.CASCADE,
        related_name="line_items",
    )
    description = models.CharField(max_length=255, blank=True)
    quantity = models.DecimalField(max_digits=10, decimal_places=2, default=1)
    unit_price = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    position = models.PositiveSmallIntegerField(default=0)

    class Meta:
        db_table = "individual_expense_line_items"
        ordering = ["position", "id"]

    def __str__(self):
        return self.description or str(self.amount)
