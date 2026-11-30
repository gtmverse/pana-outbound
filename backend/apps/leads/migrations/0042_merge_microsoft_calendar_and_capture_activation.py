# Generated manually to merge microsoft-calendar and capture-activation branches.

from django.db import migrations


class Migration(migrations.Migration):
    """Merge parallel demo-booking calendar fields with lead capture activation."""

    dependencies = [
        ("leads", "0035_alter_demobooking_meeting_link"),
        ("leads", "0041_lead_capture_activation"),
    ]

    operations = []
