from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0032_person_primary_email_unique"),
    ]

    operations = [
        migrations.AddField(
            model_name="lead",
            name="capture_ip",
            field=models.GenericIPAddressField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="lead",
            name="ip_city",
            field=models.CharField(blank=True, max_length=100),
        ),
        migrations.AddField(
            model_name="lead",
            name="ip_state",
            field=models.CharField(blank=True, max_length=100),
        ),
        migrations.AddField(
            model_name="lead",
            name="ip_country",
            field=models.CharField(blank=True, db_index=True, max_length=100),
        ),
        migrations.AddField(
            model_name="lead",
            name="location_source",
            field=models.CharField(
                blank=True,
                choices=[
                    ("contact", "Contact"),
                    ("ip", "IP"),
                    ("event", "Event"),
                    ("crm", "CRM"),
                    ("enrichment", "Enrichment"),
                ],
                default="",
                max_length=20,
            ),
        ),
        migrations.AddField(
            model_name="lead",
            name="geo_resolved_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
