from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0009_business_card_template_config_version"),
    ]

    operations = [
        migrations.AddField(
            model_name="businesscard",
            name="card_avatar_url",
            field=models.CharField(
                blank=True,
                help_text="Optional photo URL for the card; if empty, uses the member profile picture.",
                max_length=500,
                null=True,
            ),
        ),
    ]
