# Generated manually for unified CRM sync runs

import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('events', '0027_event_lead_email_enabled'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ('workspaces', '0022_workspace_deletion_scheduled'),
        ('integrations', '0012_drop_crm_legacy_integrations'),
    ]

    operations = [
        migrations.CreateModel(
            name='SyncRun',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('provider_key', models.CharField(max_length=64)),
                ('mode', models.CharField(choices=[('full', 'Full'), ('incremental', 'Incremental')], default='full', max_length=16)),
                ('status', models.CharField(choices=[('queued', 'Queued'), ('running', 'Running'), ('completed', 'Completed'), ('failed', 'Failed'), ('partial', 'Partial')], default='queued', max_length=16)),
                ('cursor', models.TextField(blank=True, default='')),
                ('processed', models.PositiveIntegerField(default=0)),
                ('created_count', models.PositiveIntegerField(default=0)),
                ('updated_count', models.PositiveIntegerField(default=0)),
                ('skipped_count', models.PositiveIntegerField(default=0)),
                ('failed_count', models.PositiveIntegerField(default=0)),
                ('errors', models.JSONField(blank=True, default=list)),
                ('config', models.JSONField(blank=True, default=dict)),
                ('started_at', models.DateTimeField(blank=True, null=True)),
                ('finished_at', models.DateTimeField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('connection', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='sync_runs', to='integrations.connection')),
                ('event', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='crm_sync_runs', to='events.event')),
                ('triggered_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='crm_sync_runs', to=settings.AUTH_USER_MODEL)),
                ('workspace', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='integration_sync_runs', to='workspaces.workspace')),
            ],
            options={
                'db_table': 'integration_sync_runs',
                'ordering': ['-created_at'],
            },
        ),
        migrations.AddIndex(
            model_name='syncrun',
            index=models.Index(fields=['connection', 'status'], name='integration_connect_4a8f21_idx'),
        ),
        migrations.AddIndex(
            model_name='syncrun',
            index=models.Index(fields=['workspace', 'created_at'], name='integration_workspa_91c2e4_idx'),
        ),
    ]
