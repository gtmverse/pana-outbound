# Generated manually for workspace-scoped Calendly OAuth

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("integrations", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="oauthstate",
            name="workspace_id",
            field=models.UUIDField(blank=True, null=True),
        ),
    ]
