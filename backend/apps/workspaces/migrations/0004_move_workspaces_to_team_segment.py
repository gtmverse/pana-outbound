"""
Every workspace and user is on the team segment now.

Workspaces on a removed individual / Olai tier move to the free tier, a
RevenueCat billing source is cleared, and plan overrides that pointed at a
removed tier are cleared.
"""

from django.db import migrations

REMOVED_TIERS = (
    'individual_solo',
    'individual_lite',
    'individual_pro',
    'individual_elite',
    'individual_host',
    'olai_pro',
    'olai_team',
    'olai_enterprise',
)


def forwards(apps, schema_editor):
    Workspace = apps.get_model('workspaces', 'Workspace')
    User = apps.get_model('users', 'User')
    WorkspacePlanOverride = apps.get_model('billing', 'WorkspacePlanOverride')

    Workspace.objects.filter(plan_tier__in=REMOVED_TIERS).update(plan_tier='free')
    Workspace.objects.filter(billing_source='revenuecat').update(billing_source='')
    WorkspacePlanOverride.objects.filter(
        effective_plan_tier__in=REMOVED_TIERS
    ).update(effective_plan_tier='')

    for ws in Workspace.objects.all().only('id', 'plan_segment', 'metadata'):
        md = dict(ws.metadata or {}) if isinstance(ws.metadata, dict) else {}
        if ws.plan_segment == 'team' and md.get('plan_segment') == 'team':
            continue
        md['plan_segment'] = 'team'
        Workspace.objects.filter(pk=ws.pk).update(plan_segment='team', metadata=md)

    for user in User.objects.all().only('id', 'metadata'):
        md = dict(user.metadata or {}) if isinstance(user.metadata, dict) else {}
        if md.get('plan_segment') == 'team':
            continue
        md['plan_segment'] = 'team'
        User.objects.filter(pk=user.pk).update(metadata=md)


class Migration(migrations.Migration):

    dependencies = [
        ('workspaces', '0003_remove_revenuecat_team_segment_default'),
        ('users', '0004_drop_olai_lifecycle_tables'),
        ('billing', '0003_remove_revenuecat_and_plan_usage'),
    ]

    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
