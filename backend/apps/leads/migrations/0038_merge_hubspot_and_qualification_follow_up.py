from django.db import migrations


class Migration(migrations.Migration):
    """Merge parallel 0036 hubspot source with qualification + follow-up branch."""

    dependencies = [
        ("leads", "0036_alter_lead_source_hubspot"),
        ("leads", "0037_lead_follow_up_fields"),
    ]

    operations = []
