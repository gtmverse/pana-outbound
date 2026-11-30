import uuid
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        ('events', '0008_alter_discoveredevent_options_and_more'),
        ('leads', '0014_lead_connection_follow_up_sent_at'),
        ('workspaces', '0012_rename_workspaces_w_workspa_idx_workspace_a_workspa_7fca5c_idx_and_more'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='Form',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('name', models.CharField(max_length=200)),
                ('description', models.TextField(blank=True, default='')),
                ('status', models.CharField(
                    choices=[('draft', 'Draft'), ('published', 'Published')],
                    default='draft',
                    max_length=20,
                )),
                ('module', models.CharField(
                    choices=[
                        ('leads', 'Leads'),
                        ('events', 'Events'),
                        ('demo_bookings', 'Demo Bookings'),
                        ('contacts', 'Contacts'),
                    ],
                    default='leads',
                    max_length=30,
                )),
                ('fields', models.JSONField(blank=True, default=list)),
                ('settings', models.JSONField(blank=True, default=dict)),
                ('lead_mapping', models.JSONField(blank=True, default=dict)),
                ('email_settings', models.JSONField(blank=True, default=dict)),
                ('view_count', models.PositiveIntegerField(default=0)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('workspace', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='forms',
                    to='workspaces.workspace',
                )),
                ('created_by', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='created_forms',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'db_table': 'forms',
                'ordering': ['-created_at'],
            },
        ),
        migrations.CreateModel(
            name='FormSubmission',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('data', models.JSONField(default=dict)),
                ('converted_to_lead', models.BooleanField(default=False)),
                ('submitted_at', models.DateTimeField(auto_now_add=True)),
                ('form', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='submissions',
                    to='forms.form',
                )),
                ('event', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='form_submissions',
                    to='events.event',
                )),
                ('lead', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='form_submissions',
                    to='leads.lead',
                )),
            ],
            options={
                'db_table': 'form_submissions',
                'ordering': ['-submitted_at'],
            },
        ),
    ]
