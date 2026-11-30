# Safety migration: add joined_at if the column is still missing on staging.

from django.db import migrations


ADD_JOINED_AT_IF_MISSING = """
ALTER TABLE workspace_memberships
ADD COLUMN IF NOT EXISTS joined_at TIMESTAMP WITH TIME ZONE NULL;
"""


class Migration(migrations.Migration):

    dependencies = [
        ('workspaces', '0017_merge_20260525_1846'),
        ('workspaces', '0017_workspacemembership_joined_at'),
    ]

    operations = [
        migrations.RunSQL(ADD_JOINED_AT_IF_MISSING, migrations.RunSQL.noop),
    ]
