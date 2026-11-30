from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("pre_event_signals", "0002_socialsignal_speaker_engagement"),
    ]

    operations = [
        migrations.AddField(
            model_name="preeventsignalconfig",
            name="raw_payload",
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
