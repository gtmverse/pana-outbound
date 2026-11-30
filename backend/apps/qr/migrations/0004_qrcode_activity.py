from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion
import uuid


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("qr", "0003_qrcode_design_config"),
    ]

    operations = [
        migrations.CreateModel(
            name="QRCodeActivity",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                (
                    "action",
                    models.CharField(
                        choices=[
                            ("qr_created", "QR Created"),
                            ("qr_updated", "QR Updated"),
                            ("qr_reverted", "QR Reverted"),
                            ("qr_disabled", "QR Disabled"),
                        ],
                        max_length=50,
                    ),
                ),
                ("details", models.TextField(blank=True)),
                ("changes", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "qr_code",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="activities",
                        to="qr.qrcode",
                    ),
                ),
                (
                    "user",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="qr_code_activities",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "db_table": "qr_code_activities",
                "ordering": ["-created_at"],
                "indexes": [
                    models.Index(
                        fields=["qr_code", "created_at"],
                        name="qr_code_act_qr_code_created_idx",
                    )
                ],
            },
        ),
    ]
