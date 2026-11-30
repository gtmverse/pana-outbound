import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("platform", "0014_external_agent"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="next_edition_requested_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="agentingestaudit",
            name="kind",
            field=models.CharField(default="ingest", max_length=16),
        ),
        migrations.AddField(
            model_name="agentingestaudit",
            name="request_hash",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
        migrations.AddField(
            model_name="agentingestaudit",
            name="status",
            field=models.CharField(default="done", max_length=16),
        ),
        migrations.AddField(
            model_name="agentingestaudit",
            name="http_status",
            field=models.PositiveIntegerField(default=200),
        ),
        migrations.AddField(
            model_name="agentingestaudit",
            name="client_ip",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
        migrations.CreateModel(
            name="AgentWebhookDebounce",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("key", models.CharField(max_length=80, unique=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
            ],
            options={"db_table": "platform_agent_webhook_debounce"},
        ),
        migrations.CreateModel(
            name="AgentAdminAudit",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("action", models.CharField(max_length=64)),
                ("target_id", models.CharField(blank=True, default="", max_length=64)),
                ("detail", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "actor",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="agent_admin_audits",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={"db_table": "platform_agent_admin_audits", "ordering": ["-created_at"]},
        ),
    ]
