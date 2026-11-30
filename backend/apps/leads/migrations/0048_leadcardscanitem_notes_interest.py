# Generated manually — optional notes + interest on card scan items

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0047_lead_additional_contacts_address"),
    ]

    operations = [
        migrations.AddField(
            model_name="leadcardscanitem",
            name="notes",
            field=models.TextField(blank=True, default=""),
        ),
        migrations.AddField(
            model_name="leadcardscanitem",
            name="event_interest_level",
            field=models.CharField(
                blank=True,
                choices=[
                    ("cold", "Cold"),
                    ("warm", "Warm"),
                    ("hot", "Hot"),
                ],
                max_length=10,
                null=True,
            ),
        ),
    ]
