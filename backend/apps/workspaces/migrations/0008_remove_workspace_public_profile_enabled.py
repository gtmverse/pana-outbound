from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("workspaces", "0007_workspace_public_profile_enabled"),
    ]

    operations = [
        migrations.RemoveField(
            model_name="workspace",
            name="public_profile_enabled",
        ),
    ]
