# Generated manually — virtual background custom image + optional avatar badge logo

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0016_businesscardtemplate_logo_vb_config"),
    ]

    operations = [
        migrations.AddField(
            model_name="businesscardtemplate",
            name="virtual_background_image_url",
            field=models.CharField(
                blank=True,
                help_text="Public URL of optional custom image for Zoom/Teams virtual background (S3)",
                max_length=500,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="businesscardtemplate",
            name="sample_badge_logo_url",
            field=models.CharField(
                blank=True,
                help_text="Optional sample logo on avatar badge (editor preview); falls back to cover logo",
                max_length=500,
                null=True,
            ),
        ),
    ]
