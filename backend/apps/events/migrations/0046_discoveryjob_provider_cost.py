from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("events", "0045_discoveryjob"),
    ]

    operations = [
        migrations.AddField(
            model_name="discoveryjob",
            name="provider_called",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="discoveryjob",
            name="cost_usd",
            field=models.FloatField(blank=True, null=True),
        ),
    ]
