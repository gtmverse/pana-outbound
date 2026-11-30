# Merge migration: two 0015 branches depended only on 0014 (role alter vs WorkspacePublicHost).
# Having a single leaf avoids ambiguous graphs and keeps migrate plans deterministic.

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("workspaces", "0015_alter_workspacemembership_role"),
        ("workspaces", "0015_workspace_public_host"),
    ]

    operations = []
