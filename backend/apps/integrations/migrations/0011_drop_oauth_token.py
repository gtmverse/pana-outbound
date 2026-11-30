# Phase 12 — ensure Connection rows are synced from oauth_tokens, then drop legacy table.

from django.db import migrations


def sync_google_token_connections(apps, schema_editor):
    OAuthToken = apps.get_model('integrations', 'OAuthToken')
    Connection = apps.get_model('integrations', 'Connection')

    for token in OAuthToken.objects.filter(provider='google'):
        conn = Connection.objects.filter(
            workspace_id=token.workspace_id,
            provider_key='google-calendar',
            external_account_id=str(token.user_id),
        ).first()
        if not conn:
            continue
        update_fields = []
        if not conn.expires_at and token.expires_at:
            conn.expires_at = token.expires_at
            update_fields.append('expires_at')
        if not conn.scopes and token.scopes:
            conn.scopes = token.scopes
            update_fields.append('scopes')
        if conn.status != 'connected':
            conn.status = 'connected'
            update_fields.append('status')
        if update_fields:
            conn.save(update_fields=update_fields)


class Migration(migrations.Migration):

    dependencies = [
        ('integrations', '0010_drop_knowlarity_integration'),
    ]

    operations = [
        migrations.RunPython(sync_google_token_connections, migrations.RunPython.noop),
        migrations.DeleteModel(
            name='OAuthToken',
        ),
    ]
