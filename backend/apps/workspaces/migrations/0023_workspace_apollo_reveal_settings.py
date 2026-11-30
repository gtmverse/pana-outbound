from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("workspaces", "0022_workspace_deletion_scheduled"),
    ]

    operations = [
        migrations.AddField(
            model_name="workspace",
            name="apollo_reveal_personal_emails",
            field=models.BooleanField(
                default=True,
                help_text="Pass reveal_personal_emails to Apollo People Match (email waterfall).",
            ),
        ),
        migrations.AddField(
            model_name="workspace",
            name="apollo_reveal_phone_number",
            field=models.BooleanField(
                default=False,
                help_text="Pass reveal_phone_number to Apollo People Match (requires webhook).",
            ),
        ),
    ]
