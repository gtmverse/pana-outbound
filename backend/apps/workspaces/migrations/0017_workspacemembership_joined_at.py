# Generated migration for adding joined_at field to WorkspaceMembership

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('workspaces', '0016_rename_workspace_p_hostnam_6a0f0d_idx_workspace_p_hostnam_860808_idx_and_more'),
    ]

    operations = [
        migrations.AddField(
            model_name='workspacemembership',
            name='joined_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
