from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("workspaces", "0010_workspace_access_request"),
    ]

    operations = [
        migrations.AddField(
            model_name="workspace",
            name="auto_approve_domain_access_requests",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="workspace",
            name="domain_access_notify_scope",
            field=models.CharField(
                choices=[
                    ("owner_only", "Owner only"),
                    ("all_admins", "All workspace admins"),
                ],
                default="owner_only",
                max_length=32,
            ),
        ),
    ]
