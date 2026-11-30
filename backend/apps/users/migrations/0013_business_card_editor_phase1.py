# Generated manually — Phase 1 business card editor (About, lead capture config).

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0012_alter_user_phone"),
    ]

    operations = [
        migrations.AddField(
            model_name="businesscardtemplate",
            name="content_alignment",
            field=models.CharField(
                choices=[("left", "Left"), ("center", "Center")],
                default="center",
                max_length=32,
            ),
        ),
        migrations.AddField(
            model_name="businesscardtemplate",
            name="lead_capture_config",
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.AddField(
            model_name="businesscard",
            name="card_title",
            field=models.CharField(blank=True, max_length=255),
        ),
        migrations.AddField(
            model_name="businesscard",
            name="location",
            field=models.CharField(blank=True, max_length=500),
        ),
        migrations.AddField(
            model_name="businesscard",
            name="bio",
            field=models.TextField(blank=True),
        ),
        migrations.AddField(
            model_name="businesscard",
            name="lead_capture_config",
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
