# Generated manually for WorkspaceCurrency + backfill

from django.db import migrations, models
import django.db.models.deletion
import uuid


def backfill_workspace_currencies(apps, schema_editor):
    Workspace = apps.get_model("workspaces", "Workspace")
    WorkspaceCurrency = apps.get_model("workspaces", "WorkspaceCurrency")

    symbols = {
        "USD": "$",
        "EUR": "€",
        "GBP": "£",
        "INR": "₹",
        "JPY": "¥",
        "AUD": "$",
        "CAD": "$",
        "CNY": "CNY",
        "SAR": "SAR",
        "ZAR": "R",
        "BND": "$",
        "AED": "AED",
    }
    names = {
        "AED": "UAE Dirham",
        "AUD": "Australian Dollar",
        "BND": "Brunei Dollar",
        "CAD": "Canadian Dollar",
        "CNY": "Yuan Renminbi",
        "EUR": "Euro",
        "GBP": "Pound Sterling",
        "INR": "Indian Rupee",
        "JPY": "Japanese Yen",
        "SAR": "Saudi Riyal",
        "USD": "United States Dollar",
        "ZAR": "South African Rand",
    }

    for ws in Workspace.objects.all():
        if WorkspaceCurrency.objects.filter(workspace_id=ws.id).exists():
            continue
        raw = (ws.currency or "USD").strip().upper()[:3]
        code = raw if len(raw) == 3 else "USD"
        WorkspaceCurrency.objects.create(
            workspace_id=ws.id,
            code=code,
            symbol=symbols.get(code, code),
            name=names.get(code, f"{code} currency"),
            decimal_places=None,
            format="auto",
            is_base=True,
        )


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("workspaces", "0005_workspace_icp_config"),
    ]

    operations = [
        migrations.CreateModel(
            name="WorkspaceCurrency",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("code", models.CharField(db_index=True, max_length=3)),
                ("symbol", models.CharField(max_length=16)),
                ("name", models.CharField(max_length=128)),
                ("decimal_places", models.PositiveSmallIntegerField(blank=True, null=True)),
                (
                    "format",
                    models.CharField(
                        choices=[
                            ("auto", "Default (Intl)"),
                            ("symbol_before", "Symbol before amount"),
                            ("symbol_after", "Symbol after amount"),
                            ("code_prefix", "Code before amount"),
                        ],
                        default="auto",
                        max_length=32,
                    ),
                ),
                ("is_base", models.BooleanField(default=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="currencies",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "workspace_currencies",
                "ordering": ["code"],
            },
        ),
        migrations.AddConstraint(
            model_name="workspacecurrency",
            constraint=models.UniqueConstraint(
                fields=("workspace", "code"),
                name="uniq_workspace_currency_code",
            ),
        ),
        migrations.RunPython(backfill_workspace_currencies, noop_reverse),
    ]
