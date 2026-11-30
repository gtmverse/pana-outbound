import uuid

from django.conf import settings
from django.db import migrations, models


def migrate_legacy_expense_and_budget_notes(apps, schema_editor):
    Expense = apps.get_model("expenses", "Expense")
    ExpenseNote = apps.get_model("expenses", "ExpenseNote")
    Budget = apps.get_model("expenses", "Budget")
    BudgetNote = apps.get_model("expenses", "BudgetNote")

    expense_batch = []
    for expense in (
        Expense.objects.exclude(description="")
        .exclude(description__isnull=True)
        .iterator(chunk_size=500)
    ):
        body = (expense.description or "").strip()
        if not body:
            continue
        expense_batch.append(
            ExpenseNote(
                id=uuid.uuid4(),
                expense_id=expense.id,
                body=body,
                mentioned_user_ids=[],
                created_by_id=getattr(expense, "created_by_id", None),
            )
        )
        if len(expense_batch) >= 500:
            ExpenseNote.objects.bulk_create(expense_batch)
            expense_batch = []
    if expense_batch:
        ExpenseNote.objects.bulk_create(expense_batch)

    budget_batch = []
    for budget in Budget.objects.iterator(chunk_size=500):
        body = (budget.notes or "").strip() or (budget.description or "").strip()
        if not body:
            continue
        budget_batch.append(
            BudgetNote(
                id=uuid.uuid4(),
                budget_id=budget.id,
                body=body,
                mentioned_user_ids=[],
                created_by_id=getattr(budget, "created_by_id", None),
            )
        )
        if len(budget_batch) >= 500:
            BudgetNote.objects.bulk_create(budget_batch)
            budget_batch = []
    if budget_batch:
        BudgetNote.objects.bulk_create(budget_batch)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("expenses", "0026_expense_activation"),
    ]

    operations = [
        migrations.CreateModel(
            name="ExpenseNote",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                ("body", models.TextField(blank=True, default="")),
                (
                    "mentioned_user_ids",
                    models.JSONField(
                        blank=True,
                        default=list,
                        help_text="Workspace member user UUIDs mentioned in this note.",
                    ),
                ),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "created_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=models.SET_NULL,
                        related_name="expense_notes_created",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "expense",
                    models.ForeignKey(
                        on_delete=models.CASCADE,
                        related_name="expense_notes",
                        to="expenses.expense",
                    ),
                ),
            ],
            options={
                "db_table": "expense_notes",
                "ordering": ["created_at"],
            },
        ),
        migrations.CreateModel(
            name="BudgetNote",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                ("body", models.TextField(blank=True, default="")),
                (
                    "mentioned_user_ids",
                    models.JSONField(
                        blank=True,
                        default=list,
                        help_text="Workspace member user UUIDs mentioned in this note.",
                    ),
                ),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "budget",
                    models.ForeignKey(
                        on_delete=models.CASCADE,
                        related_name="budget_notes",
                        to="expenses.budget",
                    ),
                ),
                (
                    "created_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=models.SET_NULL,
                        related_name="budget_notes_created",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "db_table": "budget_notes",
                "ordering": ["created_at"],
            },
        ),
        migrations.AddIndex(
            model_name="expensenote",
            index=models.Index(
                fields=["expense", "created_at"],
                name="expense_not_expense_a1b2c3_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="budgetnote",
            index=models.Index(
                fields=["budget", "created_at"],
                name="budget_note_budget__d4e5f6_idx",
            ),
        ),
        migrations.RunPython(migrate_legacy_expense_and_budget_notes, noop_reverse),
    ]
