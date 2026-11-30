# Generated manually to merge microsoft-calendar and intelligence branches.

from django.db import migrations


class Migration(migrations.Migration):
    """Merge parallel microsoft-calendar fields with site-intelligence leaf."""

    dependencies = [
        ("events", "0018_event_calendar_join_url_and_more"),
        (
            "events",
            "0031_rename_event_activ_event_i_4d5e6f_idx_event_activ_event_i_453b54_idx_and_more",
        ),
    ]

    operations = []
