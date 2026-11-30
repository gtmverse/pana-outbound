# Editor-only sample profile image persisted with the workspace template.

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0013_business_card_editor_phase1"),
    ]

    operations = [
        migrations.AddField(
            model_name="businesscardtemplate",
            name="sample_avatar_image_url",
            field=models.CharField(
                blank=True,
                help_text="Public URL of a sample avatar for editor preview (not member cards)",
                max_length=500,
                null=True,
            ),
        ),
    ]
