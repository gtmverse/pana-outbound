from django.db import migrations


class Migration(migrations.Migration):
    """Merge parallel 0028_alter_demobooking_mode with 0029 lead source branch."""

    dependencies = [
        ("leads", "0028_alter_demobooking_mode"),
        ("leads", "0029_alter_lead_source_calendly_google_meet"),
    ]

    operations = []
