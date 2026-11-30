from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0019_event_agenda_speakers"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="tags",
            field=models.JSONField(blank=True, default=list),
        ),
    ]
