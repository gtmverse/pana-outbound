from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0008_businesscardtemplate_banner_image_url"),
    ]

    operations = [
        migrations.AddField(
            model_name="businesscardtemplate",
            name="config_version",
            field=models.PositiveIntegerField(default=1),
        ),
        migrations.AddField(
            model_name="businesscard",
            name="template_config_version",
            field=models.PositiveIntegerField(default=1),
        ),
    ]
