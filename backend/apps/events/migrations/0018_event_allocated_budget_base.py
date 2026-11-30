from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0017_event_allocated_budget_currency"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="allocated_budget_base",
            field=models.DecimalField(
                blank=True,
                decimal_places=2,
                help_text="Allocated budget converted to workspace base currency at save time",
                max_digits=15,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="event",
            name="allocated_budget_base_currency_at_save",
            field=models.CharField(
                blank=True,
                help_text="Workspace base currency when allocated budget was saved",
                max_length=3,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="event",
            name="allocated_budget_exchange_rate",
            field=models.DecimalField(
                blank=True,
                decimal_places=8,
                help_text="Rate used: allocated_budget_currency → base at save",
                max_digits=18,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="event",
            name="allocated_budget_rate_date",
            field=models.DateField(
                blank=True,
                help_text="Date the allocated budget exchange rate was fetched or set",
                null=True,
            ),
        ),
    ]
