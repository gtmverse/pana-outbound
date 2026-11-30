# Generated manually

import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('events', '0001_initial'),
        ('forms', '0001_initial'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ('workspaces', '0001_initial'),
        ('integrations', '0002_oauth_state_workspace_id'),
    ]

    operations = [
        migrations.CreateModel(
            name='KnowlarityIntegration',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('knowlarity_number', models.CharField(max_length=30)),
                ('channel', models.CharField(default='Basic', max_length=20)),
                ('sr_api_key_encrypted', models.TextField(blank=True)),
                ('x_api_key_encrypted', models.TextField(blank=True)),
                ('webhook_secret', models.CharField(blank=True, max_length=64)),
                ('call_status_custom_field', models.CharField(default='call_status', help_text='Slug of workspace CustomField for call status', max_length=100)),
                ('is_active', models.BooleanField(default=True)),
                ('notifications_registered', models.BooleanField(default=False)),
                ('last_event_at', models.DateTimeField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('default_event', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='knowlarity_integrations', to='events.event')),
                ('form', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='knowlarity_integrations', to='forms.form')),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='knowlarity_integrations', to=settings.AUTH_USER_MODEL)),
                ('workspace', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='knowlarity_integrations', to='workspaces.workspace')),
            ],
            options={
                'db_table': 'knowlarity_integrations',
                'ordering': ['-created_at'],
                'unique_together': {('workspace', 'knowlarity_number')},
            },
        ),
    ]
