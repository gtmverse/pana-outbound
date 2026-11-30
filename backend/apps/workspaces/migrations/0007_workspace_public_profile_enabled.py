from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("workspaces", "0006_workspace_accent_color"),
    ]

    operations = [
        migrations.AddField(
            model_name="workspace",
            name="public_profile_enabled",
            field=models.BooleanField(default=False),
        ),
    ]
