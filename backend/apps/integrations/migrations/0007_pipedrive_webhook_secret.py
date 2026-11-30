# Generated migration for Pipedrive inbound webhook secret

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("integrations", "0006_salesforce_outbound_flag"),
    ]

    operations = [
        migrations.AddField(
            model_name="pipedriveintegration",
            name="webhook_secret",
            field=models.CharField(blank=True, max_length=64),
        ),
    ]
