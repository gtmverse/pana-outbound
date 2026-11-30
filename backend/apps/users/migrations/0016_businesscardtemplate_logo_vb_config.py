# Generated manually — sample company logo + virtual background settings JSON

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0015_businesscardtemplate_sample_social_links"),
    ]

    operations = [
        migrations.AddField(
            model_name="businesscardtemplate",
            name="sample_company_logo_url",
            field=models.CharField(
                blank=True,
                help_text="Public URL of sample company logo for editor preview (banner/badge)",
                max_length=500,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="businesscardtemplate",
            name="virtual_background_config",
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text="Saved Zoom/Teams virtual background options (QR position, size, etc.)",
            ),
        ),
    ]
