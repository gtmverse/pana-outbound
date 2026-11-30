from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0039_lead_asset_group"),
    ]

    operations = [
        migrations.AlterField(
            model_name="demobooking",
            name="mode",
            field=models.CharField(
                blank=True,
                choices=[
                    ("virtual", "Virtual"),
                    ("google_meet", "Google Meet"),
                    ("calendly", "Calendly"),
                    ("in_person", "In-Person"),
                    ("hubspot", "HubSpot"),
                ],
                max_length=50,
            ),
        ),
    ]
