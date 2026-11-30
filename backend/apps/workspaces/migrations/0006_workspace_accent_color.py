# Generated manually

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("workspaces", "0005_workspace_currencies"),
    ]

    operations = [
        migrations.AddField(
            model_name="workspace",
            name="accent_color",
            field=models.CharField(blank=True, max_length=7, null=True),
        ),
    ]
