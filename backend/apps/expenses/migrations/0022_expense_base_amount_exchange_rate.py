# Generated manually for Phase 2 multi-currency conversion

from django.db import migrations, models
import uuid


class Migration(migrations.Migration):

    dependencies = [
        ("expenses", "0021_fix_expense_user_fks_uuid"),
    ]

    operations = [
        migrations.CreateModel(
            name="ExchangeRate",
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
                ("from_currency", models.CharField(max_length=3)),
                ("to_currency", models.CharField(max_length=3)),
                ("rate", models.DecimalField(decimal_places=8, max_digits=18)),
                ("effective_date", models.DateField()),
                (
                    "source",
                    models.CharField(
                        default="frankfurter",
                        help_text="frankfurter | open_er_api | manual",
                        max_length=20,
                    ),
                ),
                ("fetched_at", models.DateTimeField(auto_now_add=True)),
            ],
            options={
                "db_table": "exchange_rates",
                "ordering": ["-effective_date"],
            },
        ),
        migrations.AddField(
            model_name="expense",
            name="amount_base",
            field=models.DecimalField(
                blank=True,
                decimal_places=2,
                help_text="Amount converted to workspace base currency at save time",
                max_digits=15,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="expense",
            name="base_currency_at_save",
            field=models.CharField(
                blank=True,
                help_text="Workspace base currency at the time this expense was saved",
                max_length=3,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="expense",
            name="exchange_rate",
            field=models.DecimalField(
                blank=True,
                decimal_places=8,
                help_text="Rate used: expense.currency → base_currency_at_save",
                max_digits=18,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="expense",
            name="manual_exchange_rate",
            field=models.BooleanField(
                default=False,
                help_text="True if user manually set the rate rather than using auto-fetch",
            ),
        ),
        migrations.AddField(
            model_name="expense",
            name="rate_date",
            field=models.DateField(
                blank=True,
                help_text="Date the exchange rate was fetched or set",
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="budget",
            name="has_unconverted",
            field=models.BooleanField(
                default=False,
                help_text="True when event has expenses missing amount_base conversion",
            ),
        ),
        migrations.AddIndex(
            model_name="exchangerate",
            index=models.Index(
                fields=["from_currency", "to_currency", "effective_date"],
                name="idx_exchange_rate_lookup",
            ),
        ),
        migrations.AddConstraint(
            model_name="exchangerate",
            constraint=models.UniqueConstraint(
                fields=("from_currency", "to_currency", "effective_date"),
                name="uniq_exchange_rate_pair_date",
            ),
        ),
    ]
