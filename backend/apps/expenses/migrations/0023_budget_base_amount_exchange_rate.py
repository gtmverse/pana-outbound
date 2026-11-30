from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("expenses", "0022_expense_base_amount_exchange_rate"),
    ]

    operations = [
        migrations.AddField(
            model_name="budget",
            name="base_currency_at_save",
            field=models.CharField(
                blank=True,
                help_text="Workspace base currency at the time this budget was saved",
                max_length=3,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="budget",
            name="exchange_rate",
            field=models.DecimalField(
                blank=True,
                decimal_places=8,
                help_text="Rate used: currency → base_currency_at_save",
                max_digits=18,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="budget",
            name="rate_date",
            field=models.DateField(
                blank=True,
                help_text="Date the exchange rate was fetched or set",
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="budget",
            name="total_budget_base",
            field=models.DecimalField(
                blank=True,
                decimal_places=2,
                help_text="Total budget converted to workspace base currency at save time",
                max_digits=12,
                null=True,
            ),
        ),
    ]
