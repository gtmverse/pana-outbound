# Phase 12 — migrate CRM integration state to Connection, drop legacy tables.

from django.db import migrations


def _decrypt_token(integration, field_name):
    encrypted = getattr(integration, field_name, None)
    if not encrypted:
        return ''
    try:
        return integration.decrypt_token(encrypted)
    except Exception:
        return ''


def copy_crm_state_to_connections(apps, schema_editor):
    Connection = apps.get_model('integrations', 'Connection')

    HubSpotIntegration = apps.get_model('integrations', 'HubSpotIntegration')
    for legacy in HubSpotIntegration.objects.all():
        conn = Connection.objects.filter(
            workspace_id=legacy.workspace_id,
            provider_key='hubspot',
            external_account_id='',
        ).first()
        if not conn:
            continue
        config = dict(conn.config or {})
        if legacy.default_sync_event_id and not config.get('default_sync_event_id'):
            config['default_sync_event_id'] = str(legacy.default_sync_event_id)
        if legacy.hubspot_portal_id and not config.get('hubspot_portal_id'):
            config['hubspot_portal_id'] = legacy.hubspot_portal_id
        creds = dict(conn.credentials or {})
        if not creds.get('access_token'):
            creds['access_token'] = _decrypt_token(legacy, 'access_token_encrypted')
        if not creds.get('refresh_token'):
            creds['refresh_token'] = _decrypt_token(legacy, 'refresh_token_encrypted')
        conn.config = config
        conn.credentials = creds
        if not conn.expires_at and legacy.expires_at:
            conn.expires_at = legacy.expires_at
        if not conn.created_by_id and legacy.user_id:
            conn.created_by_id = legacy.user_id
        conn.save(update_fields=['config', 'credentials', 'expires_at', 'created_by'])

    PipedriveIntegration = apps.get_model('integrations', 'PipedriveIntegration')
    for legacy in PipedriveIntegration.objects.all():
        conn = Connection.objects.filter(
            workspace_id=legacy.workspace_id,
            provider_key='pipedrive',
            external_account_id='',
        ).first()
        if not conn:
            continue
        config = dict(conn.config or {})
        if legacy.pipedrive_company_domain and not config.get('pipedrive_company_domain'):
            config['pipedrive_company_domain'] = legacy.pipedrive_company_domain
        creds = dict(conn.credentials or {})
        if not creds.get('access_token'):
            creds['access_token'] = _decrypt_token(legacy, 'access_token_encrypted')
        if not creds.get('refresh_token'):
            creds['refresh_token'] = _decrypt_token(legacy, 'refresh_token_encrypted')
        if legacy.webhook_secret and not creds.get('webhook_secret'):
            creds['webhook_secret'] = legacy.webhook_secret
        conn.config = config
        conn.credentials = creds
        if not conn.expires_at and legacy.expires_at:
            conn.expires_at = legacy.expires_at
        if not conn.created_by_id and legacy.user_id:
            conn.created_by_id = legacy.user_id
        conn.save(update_fields=['config', 'credentials', 'expires_at', 'created_by'])

    SalesforceIntegration = apps.get_model('integrations', 'SalesforceIntegration')
    for legacy in SalesforceIntegration.objects.all():
        conn = Connection.objects.filter(
            workspace_id=legacy.workspace_id,
            provider_key='salesforce',
            external_account_id='',
        ).first()
        if not conn:
            continue
        config = dict(conn.config or {})
        if legacy.salesforce_org_id and not config.get('salesforce_org_id'):
            config['salesforce_org_id'] = legacy.salesforce_org_id
        if legacy.salesforce_user_id and not config.get('salesforce_user_id'):
            config['salesforce_user_id'] = legacy.salesforce_user_id
        if legacy.outbound_messages_configured and not config.get('outbound_messages_configured'):
            config['outbound_messages_configured'] = True
            config['auto_sync_configured'] = True
        creds = dict(conn.credentials or {})
        if not creds.get('access_token'):
            creds['access_token'] = _decrypt_token(legacy, 'access_token_encrypted')
        if not creds.get('refresh_token'):
            creds['refresh_token'] = _decrypt_token(legacy, 'refresh_token_encrypted')
        if legacy.instance_url and not creds.get('instance_url'):
            creds['instance_url'] = legacy.instance_url
        conn.config = config
        conn.credentials = creds
        if not conn.expires_at and legacy.expires_at:
            conn.expires_at = legacy.expires_at
        if not conn.created_by_id and legacy.user_id:
            conn.created_by_id = legacy.user_id
        conn.save(update_fields=['config', 'credentials', 'expires_at', 'created_by'])

    CalendlyIntegration = apps.get_model('integrations', 'CalendlyIntegration')
    for legacy in CalendlyIntegration.objects.filter(is_active=True):
        conn = Connection.objects.filter(
            workspace_id=legacy.workspace_id,
            provider_key='calendly',
            external_account_id=str(legacy.user_id),
        ).first()
        if not conn:
            continue
        config = dict(conn.config or {})
        if legacy.calendly_user_uri and not config.get('calendly_user_uri'):
            config['calendly_user_uri'] = legacy.calendly_user_uri
        if legacy.calendly_organization_uri and not config.get('calendly_organization_uri'):
            config['calendly_organization_uri'] = legacy.calendly_organization_uri
        if legacy.calendly_email and not config.get('calendly_email'):
            config['calendly_email'] = legacy.calendly_email
        if legacy.calendly_name and not config.get('calendly_name'):
            config['calendly_name'] = legacy.calendly_name
        if legacy.webhook_id and not config.get('webhook_id'):
            config['webhook_id'] = legacy.webhook_id
        creds = dict(conn.credentials or {})
        if not creds.get('access_token'):
            creds['access_token'] = _decrypt_token(legacy, 'access_token_encrypted')
        if not creds.get('refresh_token'):
            creds['refresh_token'] = _decrypt_token(legacy, 'refresh_token_encrypted')
        conn.config = config
        conn.credentials = creds
        if not conn.expires_at and legacy.expires_at:
            conn.expires_at = legacy.expires_at
        if not conn.created_by_id and legacy.user_id:
            conn.created_by_id = legacy.user_id
        conn.save(update_fields=['config', 'credentials', 'expires_at', 'created_by'])


class Migration(migrations.Migration):

    dependencies = [
        ('integrations', '0011_drop_oauth_token'),
    ]

    operations = [
        migrations.RunPython(copy_crm_state_to_connections, migrations.RunPython.noop),
        migrations.DeleteModel(name='HubSpotIntegration'),
        migrations.DeleteModel(name='PipedriveIntegration'),
        migrations.DeleteModel(name='SalesforceIntegration'),
        migrations.DeleteModel(name='CalendlyIntegration'),
    ]
