# Phase 12 — migrate Knowlarity operational state to Connection, drop legacy table.

from django.db import migrations


def copy_knowlarity_state_to_connections(apps, schema_editor):
    KnowlarityIntegration = apps.get_model('integrations', 'KnowlarityIntegration')
    Connection = apps.get_model('integrations', 'Connection')

    for legacy in KnowlarityIntegration.objects.filter(is_active=True):
        conn = Connection.objects.filter(
            workspace_id=legacy.workspace_id,
            provider_key='knowlarity',
            external_account_id=legacy.knowlarity_number,
        ).first()
        if not conn:
            continue
        config = dict(conn.config or {})
        if legacy.notifications_registered:
            config['notifications_registered'] = True
        if legacy.last_event_at:
            config['last_event_at'] = legacy.last_event_at.isoformat()
        if legacy.call_status_custom_field:
            config['call_status_custom_field'] = legacy.call_status_custom_field
        if legacy.form_id and not config.get('form_id'):
            config['form_id'] = str(legacy.form_id)
        if legacy.default_event_id and not config.get('default_event_id'):
            config['default_event_id'] = str(legacy.default_event_id)
        if legacy.channel and not config.get('knowlarity_channel'):
            config['knowlarity_channel'] = legacy.channel
        conn.config = config
        if legacy.last_event_at and not conn.last_sync_at:
            conn.last_sync_at = legacy.last_event_at
            conn.save(update_fields=['config', 'last_sync_at'])
        else:
            conn.save(update_fields=['config'])


class Migration(migrations.Migration):

    dependencies = [
        ('integrations', '0009_integration_webhook_event'),
    ]

    operations = [
        migrations.RunPython(copy_knowlarity_state_to_connections, migrations.RunPython.noop),
        migrations.DeleteModel(
            name='KnowlarityIntegration',
        ),
    ]
