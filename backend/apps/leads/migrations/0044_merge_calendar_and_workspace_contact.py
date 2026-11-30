# Generated manually to merge microsoft-calendar with workspace-contact leaves.

from django.db import migrations


class Migration(migrations.Migration):
    """Merge parallel calendar booking fields with workspace contact lifecycle."""

    dependencies = [
        ("leads", "0042_merge_microsoft_calendar_and_capture_activation"),
        ("leads", "0043_sync_model_state"),
    ]

    operations = []
