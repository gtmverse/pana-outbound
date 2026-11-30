# Generated manually for email_campaigns app

import apps.integrations.credentials
from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion
import uuid


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        ('workspaces', '0022_workspace_deletion_scheduled'),
        ('leads', '0032_person_primary_email_unique'),
        ('emails', '0004_emailtemplate_platform_template_id'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='MailboxConnection',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('provider', models.CharField(choices=[('gmail', 'Gmail'), ('outlook', 'Outlook')], max_length=32)),
                ('email_address', models.EmailField(max_length=254)),
                ('display_name', models.CharField(blank=True, default='', max_length=255)),
                ('credentials', apps.integrations.credentials.EncryptedJSONField(db_column='credentials_encrypted', default=dict)),
                ('status', models.CharField(choices=[('connected', 'Connected'), ('expired', 'Expired'), ('error', 'Error'), ('disconnected', 'Disconnected')], default='connected', max_length=32)),
                ('expires_at', models.DateTimeField(blank=True, null=True)),
                ('last_error', models.TextField(blank=True, default='')),
                ('daily_send_count', models.PositiveIntegerField(default=0)),
                ('daily_send_reset_at', models.DateField(blank=True, null=True)),
                ('daily_send_limit', models.PositiveIntegerField(default=500)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='mailbox_connections', to=settings.AUTH_USER_MODEL)),
                ('workspace', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='mailbox_connections', to='workspaces.workspace')),
            ],
            options={
                'db_table': 'mailbox_connections',
            },
        ),
        migrations.CreateModel(
            name='EmailSequence',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('name', models.CharField(max_length=255)),
                ('description', models.TextField(blank=True, default='')),
                ('status', models.CharField(choices=[('draft', 'Draft'), ('active', 'Active'), ('paused', 'Paused'), ('archived', 'Archived')], default='draft', max_length=32)),
                ('trigger_type', models.CharField(choices=[('lead_created', 'Lead Created'), ('lead_status_change', 'Lead Status Changed'), ('manual_enrollment', 'Manual Enrollment')], default='lead_created', max_length=50)),
                ('trigger_conditions', models.JSONField(blank=True, default=dict)),
                ('send_window_start', models.TimeField(blank=True, null=True)),
                ('send_window_end', models.TimeField(blank=True, null=True)),
                ('timezone', models.CharField(blank=True, default='UTC', max_length=64)),
                ('require_consent', models.BooleanField(default=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('created_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='created_email_sequences', to=settings.AUTH_USER_MODEL)),
                ('sender_connection', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='sequences', to='email_campaigns.mailboxconnection')),
                ('workspace', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='email_sequences', to='workspaces.workspace')),
            ],
            options={
                'db_table': 'email_sequences',
                'ordering': ['-created_at'],
            },
        ),
        migrations.CreateModel(
            name='EmailCampaign',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('name', models.CharField(max_length=255)),
                ('subject', models.CharField(blank=True, default='', max_length=500)),
                ('body_html', models.TextField(blank=True, default='')),
                ('audience_filter', models.JSONField(blank=True, default=dict)),
                ('require_consent', models.BooleanField(default=True)),
                ('status', models.CharField(choices=[('draft', 'Draft'), ('scheduled', 'Scheduled'), ('sending', 'Sending'), ('completed', 'Completed'), ('cancelled', 'Cancelled'), ('failed', 'Failed')], default='draft', max_length=32)),
                ('scheduled_at', models.DateTimeField(blank=True, null=True)),
                ('started_at', models.DateTimeField(blank=True, null=True)),
                ('completed_at', models.DateTimeField(blank=True, null=True)),
                ('total_recipients', models.PositiveIntegerField(default=0)),
                ('sent_count', models.PositiveIntegerField(default=0)),
                ('failed_count', models.PositiveIntegerField(default=0)),
                ('skipped_count', models.PositiveIntegerField(default=0)),
                ('opened_count', models.PositiveIntegerField(default=0)),
                ('clicked_count', models.PositiveIntegerField(default=0)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('created_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='created_email_campaigns', to=settings.AUTH_USER_MODEL)),
                ('email_template', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='campaigns', to='emails.emailtemplate')),
                ('sender_connection', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='campaigns', to='email_campaigns.mailboxconnection')),
                ('workspace', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='email_campaigns', to='workspaces.workspace')),
            ],
            options={
                'db_table': 'email_campaigns',
                'ordering': ['-created_at'],
            },
        ),
        migrations.CreateModel(
            name='SequenceStep',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('step_order', models.PositiveSmallIntegerField()),
                ('delay_days', models.PositiveIntegerField(default=0)),
                ('delay_hours', models.PositiveIntegerField(default=0)),
                ('subject', models.CharField(blank=True, default='', max_length=500)),
                ('body_html', models.TextField(blank=True, default='')),
                ('is_enabled', models.BooleanField(default=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('email_template', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='sequence_steps', to='emails.emailtemplate')),
                ('sequence', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='steps', to='email_campaigns.emailsequence')),
            ],
            options={
                'db_table': 'email_sequence_steps',
                'ordering': ['step_order'],
                'unique_together': {('sequence', 'step_order')},
            },
        ),
        migrations.CreateModel(
            name='SequenceEnrollment',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('current_step_order', models.PositiveSmallIntegerField(default=1)),
                ('status', models.CharField(choices=[('active', 'Active'), ('completed', 'Completed'), ('paused', 'Paused'), ('unsubscribed', 'Unsubscribed'), ('failed', 'Failed')], default='active', max_length=32)),
                ('enrolled_at', models.DateTimeField(auto_now_add=True)),
                ('next_send_at', models.DateTimeField(blank=True, null=True)),
                ('last_sent_at', models.DateTimeField(blank=True, null=True)),
                ('lead', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='sequence_enrollments', to='leads.lead')),
                ('sender_connection', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='enrollments', to='email_campaigns.mailboxconnection')),
                ('sequence', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='enrollments', to='email_campaigns.emailsequence')),
            ],
            options={
                'db_table': 'email_sequence_enrollments',
            },
        ),
        migrations.CreateModel(
            name='EmailUnsubscribe',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('email', models.EmailField(max_length=254)),
                ('source', models.CharField(choices=[('link', 'Unsubscribe Link'), ('manual', 'Manual'), ('bounce', 'Bounce')], default='link', max_length=32)),
                ('unsubscribed_at', models.DateTimeField(auto_now_add=True)),
                ('workspace', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='email_unsubscribes', to='workspaces.workspace')),
            ],
            options={
                'db_table': 'email_unsubscribes',
                'unique_together': {('workspace', 'email')},
            },
        ),
        migrations.CreateModel(
            name='EmailSendLog',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('recipient_email', models.EmailField(max_length=254)),
                ('provider_message_id', models.CharField(blank=True, default='', max_length=255)),
                ('status', models.CharField(choices=[('queued', 'Queued'), ('sent', 'Sent'), ('failed', 'Failed'), ('skipped', 'Skipped')], default='queued', max_length=32)),
                ('error_message', models.TextField(blank=True, default='')),
                ('tracking_token', models.CharField(blank=True, db_index=True, default='', max_length=64)),
                ('opened_at', models.DateTimeField(blank=True, null=True)),
                ('clicked_at', models.DateTimeField(blank=True, null=True)),
                ('sent_at', models.DateTimeField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('campaign', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='send_logs', to='email_campaigns.emailcampaign')),
                ('lead', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='email_send_logs', to='leads.lead')),
                ('mailbox_connection', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='send_logs', to='email_campaigns.mailboxconnection')),
                ('sequence_enrollment', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='send_logs', to='email_campaigns.sequenceenrollment')),
                ('sequence_step', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='send_logs', to='email_campaigns.sequencestep')),
                ('workspace', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='email_send_logs', to='workspaces.workspace')),
            ],
            options={
                'db_table': 'email_send_logs',
                'ordering': ['-created_at'],
            },
        ),
        migrations.AddIndex(
            model_name='mailboxconnection',
            index=models.Index(fields=['workspace', 'user'], name='mailbox_con_workspa_idx'),
        ),
        migrations.AddIndex(
            model_name='mailboxconnection',
            index=models.Index(fields=['workspace', 'status'], name='mailbox_con_workspa_status_idx'),
        ),
        migrations.AlterUniqueTogether(
            name='mailboxconnection',
            unique_together={('workspace', 'user', 'provider')},
        ),
        migrations.AddIndex(
            model_name='sequenceenrollment',
            index=models.Index(fields=['status', 'next_send_at'], name='email_seq_e_status_idx'),
        ),
        migrations.AddIndex(
            model_name='sequenceenrollment',
            index=models.Index(fields=['sequence', 'lead'], name='email_seq_e_seq_lead_idx'),
        ),
        migrations.AddIndex(
            model_name='emailunsubscribe',
            index=models.Index(fields=['workspace', 'email'], name='email_unsub_ws_email_idx'),
        ),
        migrations.AddIndex(
            model_name='emailsendlog',
            index=models.Index(fields=['workspace', 'status'], name='email_send_log_ws_st_idx'),
        ),
        migrations.AddIndex(
            model_name='emailsendlog',
            index=models.Index(fields=['campaign', 'lead'], name='email_send_log_camp_lead_idx'),
        ),
        migrations.AddIndex(
            model_name='emailsendlog',
            index=models.Index(fields=['sequence_enrollment', 'sequence_step'], name='email_send_log_enr_step_idx'),
        ),
        migrations.AddConstraint(
            model_name='emailsendlog',
            constraint=models.UniqueConstraint(condition=models.Q(('campaign__isnull', False)), fields=('campaign', 'lead'), name='unique_campaign_lead_send'),
        ),
        migrations.AddConstraint(
            model_name='emailsendlog',
            constraint=models.UniqueConstraint(condition=models.Q(('sequence_enrollment__isnull', False)), fields=('sequence_enrollment', 'sequence_step'), name='unique_enrollment_step_send'),
        ),
    ]
