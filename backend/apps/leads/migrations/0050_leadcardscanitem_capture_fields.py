# Optional qualification / follow-up payload on card scan items

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0049_leadactivity_indexes_and_lead_workspace_event"),
    ]

    operations = [
        migrations.AddField(
            model_name="leadcardscanitem",
            name="capture_fields",
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
