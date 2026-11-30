from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0016_rename_event_activ_event_i_6f0b0d_idx_event_activ_event_i_66a5e1_idx"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="allocated_budget_currency",
            field=models.CharField(
                blank=True,
                help_text="ISO currency code for allocated_budget at time of entry",
                max_length=3,
                null=True,
            ),
        ),
    ]
