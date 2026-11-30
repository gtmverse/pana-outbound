from django.db import migrations

#: Mirrors LinkedInConnection's field defaults at the time this migration was written.
_DEFAULTS = {
    'message_daily_limit': 40,
    'connection_request_daily_limit': 30,
    'inmail_daily_limit': 20,
    'daily_send_limit': 50,
}


def seed_from_connections(apps, schema_editor):
    """Carry each workspace's existing caps onto the new workspace-level record.

    Workspaces that already tuned their limits keep those numbers when the next
    account is connected; without this they would be reset to the defaults once.
    Disconnected accounts are included as a fallback so a workspace that already
    removed every account is not left on the defaults either.
    """
    LinkedInConnection = apps.get_model('linkedin_campaigns', 'LinkedInConnection')
    LinkedInWorkspaceLimits = apps.get_model('linkedin_campaigns', 'LinkedInWorkspaceLimits')

    workspace_ids = (
        LinkedInConnection.objects.values_list('workspace_id', flat=True).distinct()
    )
    for workspace_id in workspace_ids:
        if LinkedInWorkspaceLimits.objects.filter(workspace_id=workspace_id).exists():
            continue
        source = (
            LinkedInConnection.objects.filter(workspace_id=workspace_id)
            .exclude(status='disconnected')
            .order_by('-is_default', '-updated_at')
            .first()
            or LinkedInConnection.objects.filter(workspace_id=workspace_id)
            .order_by('-updated_at')
            .first()
        )
        if source is None:
            continue
        LinkedInWorkspaceLimits.objects.create(
            workspace_id=workspace_id,
            **{
                field: getattr(source, field, None) or default
                for field, default in _DEFAULTS.items()
            },
        )


def noop_reverse(apps, schema_editor):
    """Nothing to undo — the rows are the workspace's own settings."""


class Migration(migrations.Migration):

    dependencies = [
        ('linkedin_campaigns', '0021_linkedinworkspacelimits'),
    ]

    operations = [
        migrations.RunPython(seed_from_connections, noop_reverse),
    ]
