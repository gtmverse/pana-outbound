from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0027_merge_0023_person_linkedin_and_salesforce_source"),
    ]

    operations = [
        migrations.AddField(
            model_name="demobooking",
            name="calendly_event_type_uri",
            field=models.CharField(blank=True, max_length=500),
        ),
    ]
