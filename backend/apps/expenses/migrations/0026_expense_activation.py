# Link expenses to event activations

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0028_event_activations_touchpoint_types"),
        ("expenses", "0025_seed_default_expense_categories"),
    ]

    operations = [
        migrations.AddField(
            model_name="expense",
            name="activation",
            field=models.ForeignKey(
                blank=True,
                help_text="Optional event activation this expense is attributed to",
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="expenses",
                to="events.eventactivation",
            ),
        ),
    ]
