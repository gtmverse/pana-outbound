from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0031_individual_qr_link"),
    ]

    operations = [
        migrations.AddField(
            model_name="individualqrlink",
            name="content",
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.AlterField(
            model_name="individualqrlink",
            name="kind",
            field=models.CharField(
                choices=[
                    ("website", "Website"),
                    ("file", "File"),
                    ("images", "Images"),
                    ("vcard", "vCard"),
                    ("video", "Video"),
                    ("multi", "Multi URL"),
                    ("socials", "Socials"),
                    ("app", "App"),
                ],
                max_length=12,
            ),
        ),
    ]
