from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("qr", "0001_add_qr_codes"),
    ]

    operations = [
        migrations.AddField(
            model_name="qrcode",
            name="custom_type",
            field=models.CharField(blank=True, max_length=50, null=True),
        ),
        migrations.AlterField(
            model_name="qrcode",
            name="type",
            field=models.CharField(
                choices=[
                    ("REGISTRATION", "Registration"),
                    ("BADGE", "Badge"),
                    ("BOOTH", "Booth"),
                    ("SESSION", "Session"),
                    ("SPONSOR", "Sponsor"),
                    ("NETWORKING", "Networking"),
                    ("CUSTOM", "Custom"),
                ],
                max_length=20,
            ),
        ),
    ]
