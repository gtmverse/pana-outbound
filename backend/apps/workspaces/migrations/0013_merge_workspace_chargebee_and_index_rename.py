# Merge migration: two 0012 branches depended only on 0011 (Chargebee fields vs index renames).
# Having a single leaf avoids ambiguous graphs and keeps migrate plans deterministic.

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('workspaces', '0012_workspace_chargebee_billing'),
        ('workspaces', '0012_rename_workspaces_w_workspa_idx_workspace_a_workspa_7fca5c_idx_and_more'),
    ]

    operations = []
