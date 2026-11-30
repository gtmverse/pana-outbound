# Sample links for template editor preview (stored JSON array of {type, url}).

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0014_businesscardtemplate_sample_avatar_image_url"),
    ]

    operations = [
        migrations.AddField(
            model_name="businesscardtemplate",
            name="sample_social_links",
            field=models.JSONField(
                blank=True,
                default=list,
                help_text="Sample social/contact links for editor preview only",
            ),
        ),
    ]
