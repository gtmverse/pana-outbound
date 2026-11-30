from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0022_event_target_icp"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="event_goals",
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text=(
                    "Objectives and expected key results for this event. "
                    "Maps objective keys to lists of key-result keys."
                ),
            ),
        ),
    ]
