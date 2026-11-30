from django.db import migrations


class Migration(migrations.Migration):
    """Merge parallel leads branches after 0022."""

    dependencies = [
        ("leads", "0023_person_linkedin_url"),
        ("leads", "0026_alter_lead_source_salesforce"),
    ]

    operations = []
