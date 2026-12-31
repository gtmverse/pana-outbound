from django.db import migrations


class Migration(migrations.Migration):
    """Join main's AI usage migration with this branch's prospect-list and sample-cap migrations."""

    dependencies = [
        ("outbound", "0023_ai_usage_day"),
        ("outbound", "0024_sample_size_cap_20"),
    ]

    operations = []
