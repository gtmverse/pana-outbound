# Generated manually — add dismissed status for Discover review actions

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0042_backfill_event_datetimes"),
    ]

    operations = [
        migrations.AlterField(
            model_name="discoveredevent",
            name="status",
            field=models.CharField(
                choices=[
                    ("suggested", "Suggested"),
                    ("stale", "Stale"),
                    ("converted", "Converted"),
                    ("dismissed", "Dismissed"),
                ],
                db_index=True,
                default="suggested",
                max_length=20,
            ),
        ),
    ]
