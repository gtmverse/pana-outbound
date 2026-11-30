# Generated manually to resolve dual 0004 leaf nodes after merging
# pricing-restriction (workspace_plan_override) with dev-stage (revenuecat).

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('billing', '0004_revenuecat_webhook_events'),
        ('billing', '0004_workspace_plan_override'),
    ]

    operations = []
