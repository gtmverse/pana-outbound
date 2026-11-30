from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        (
            "workspaces",
            "0020_rename_workspace_p_hostnam_6a0f0d_idx_workspace_p_hostnam_860808_idx_and_more",
        ),
    ]

    operations = [
        migrations.AddField(
            model_name="workspaceicpconfig",
            name="signal_weight_overrides",
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text="Per-workspace signal type weight overrides",
            ),
        ),
    ]
