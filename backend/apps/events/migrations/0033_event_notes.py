from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0032_merge_microsoft_calendar_and_intelligence"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="notes",
            field=models.TextField(
                blank=True,
                help_text="Internal team notes about this event (not shown publicly).",
            ),
        ),
    ]
