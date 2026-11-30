from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0021_event_company_participation"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="target_icp",
            field=models.TextField(
                blank=True,
                help_text=(
                    "Event-specific ideal customer profile. Used for ICP scoring when set; "
                    "falls back to workspace ICP when empty."
                ),
            ),
        ),
    ]
