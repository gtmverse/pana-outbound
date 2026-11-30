from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("workspaces", "0018_ensure_workspacemembership_joined_at"),
    ]

    operations = [
        migrations.AlterField(
            model_name="workspace",
            name="subdomain_enabled",
            field=models.BooleanField(
                default=False,
                help_text="When enabled, public share URLs use https://{slug}.PUBLIC_BASE_DOMAIN",
            ),
        ),
    ]
