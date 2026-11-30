import uuid

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0032_individual_qr_content"),
        ("workspaces", "0001_initial"),
    ]

    operations = [
        migrations.CreateModel(
            name="IndividualExpense",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("title", models.CharField(max_length=200)),
                ("spent_on", models.DateField()),
                ("currency", models.CharField(default="USD", max_length=3)),
                ("category", models.CharField(blank=True, max_length=80)),
                ("notes", models.TextField(blank=True)),
                ("bill_file_url", models.URLField(blank=True, max_length=2000)),
                ("bill_file_name", models.CharField(blank=True, max_length=255)),
                ("bill_content_type", models.CharField(blank=True, max_length=120)),
                ("amount", models.DecimalField(decimal_places=2, default=0, max_digits=12)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "owner",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="individual_expenses",
                        to="users.user",
                    ),
                ),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="individual_expenses",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "individual_expenses",
                "ordering": ["-spent_on", "-created_at"],
            },
        ),
        migrations.CreateModel(
            name="IndividualExpenseLineItem",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("description", models.CharField(blank=True, max_length=255)),
                ("amount", models.DecimalField(decimal_places=2, max_digits=12)),
                ("position", models.PositiveSmallIntegerField(default=0)),
                (
                    "expense",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="line_items",
                        to="users.individualexpense",
                    ),
                ),
            ],
            options={
                "db_table": "individual_expense_line_items",
                "ordering": ["position", "id"],
            },
        ),
        migrations.AddIndex(
            model_name="individualexpense",
            index=models.Index(
                fields=["workspace", "owner", "spent_on"],
                name="individual_exp_owner_spent_idx",
            ),
        ),
    ]
