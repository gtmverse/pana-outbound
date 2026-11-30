from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("qr", "0002_qrcode_custom_type"),
    ]

    operations = [
        migrations.AddField(
            model_name="qrcode",
            name="design_config",
            field=models.JSONField(blank=True, null=True),
        ),
    ]
