# Generated manually for workspace-managed mailboxes

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def forwards_workspace_mailboxes(apps, schema_editor):
    MailboxConnection = apps.get_model('email_campaigns', 'MailboxConnection')
    seen_defaults = set()

    for conn in MailboxConnection.objects.all().order_by('created_at'):
        # Preserve ownership as audit metadata.
        if getattr(conn, 'user_id', None) and not conn.connected_by_id:
            conn.connected_by_id = conn.user_id

        if conn.provider in ('gmail', 'outlook'):
            conn.auth_type = 'oauth2'
        elif conn.provider == 'smtp':
            conn.auth_type = 'smtp'

        if conn.email_address:
            conn.email_address = conn.email_address.strip().lower()

        # One default connected mailbox per workspace (oldest first).
        if (
            conn.status == 'connected'
            and conn.workspace_id not in seen_defaults
        ):
            conn.is_default = True
            seen_defaults.add(conn.workspace_id)
        else:
            conn.is_default = False

        conn.save(
            update_fields=[
                'connected_by_id',
                'auth_type',
                'email_address',
                'is_default',
            ]
        )


def backwards_noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('email_campaigns', '0001_initial'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name='mailboxconnection',
            name='connected_by',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='connected_mailboxes',
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddField(
            model_name='mailboxconnection',
            name='label',
            field=models.CharField(blank=True, default='', max_length=255),
        ),
        migrations.AddField(
            model_name='mailboxconnection',
            name='is_default',
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name='mailboxconnection',
            name='auth_type',
            field=models.CharField(
                choices=[('oauth2', 'OAuth2'), ('smtp', 'SMTP')],
                default='oauth2',
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name='mailboxconnection',
            name='config',
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.AlterField(
            model_name='mailboxconnection',
            name='provider',
            field=models.CharField(
                choices=[
                    ('gmail', 'Gmail'),
                    ('outlook', 'Outlook'),
                    ('smtp', 'SMTP'),
                ],
                max_length=32,
            ),
        ),
        migrations.RunPython(forwards_workspace_mailboxes, backwards_noop),
        migrations.AlterUniqueTogether(
            name='mailboxconnection',
            unique_together=set(),
        ),
        migrations.RemoveIndex(
            model_name='mailboxconnection',
            name='mailbox_con_workspa_idx',
        ),
        migrations.RemoveField(
            model_name='mailboxconnection',
            name='user',
        ),
        migrations.AddIndex(
            model_name='mailboxconnection',
            index=models.Index(
                fields=['workspace', 'is_default'],
                name='mailbox_con_ws_default_idx',
            ),
        ),
        migrations.AddConstraint(
            model_name='mailboxconnection',
            constraint=models.UniqueConstraint(
                condition=models.Q(('is_default', True)),
                fields=('workspace',),
                name='unique_default_mailbox_per_workspace',
            ),
        ),
        migrations.AddConstraint(
            model_name='mailboxconnection',
            constraint=models.UniqueConstraint(
                condition=models.Q(('status', 'disconnected'), _negated=True),
                fields=('workspace', 'email_address'),
                name='unique_active_mailbox_email_per_workspace',
            ),
        ),
        migrations.AddField(
            model_name='emailsendlog',
            name='source',
            field=models.CharField(
                blank=True,
                choices=[
                    ('campaign', 'Campaign'),
                    ('sequence', 'Sequence'),
                    ('lead_trigger', 'Lead trigger'),
                    ('event_trigger', 'Event trigger'),
                    ('form_auto_reply', 'Form auto-reply'),
                    ('connection_follow_up', 'Connection follow-up'),
                    ('mailbox_test', 'Mailbox test'),
                    ('other', 'Other'),
                ],
                default='',
                max_length=32,
            ),
        ),
    ]
