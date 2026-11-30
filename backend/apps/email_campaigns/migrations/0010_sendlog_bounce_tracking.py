# Generated manually for hard-bounce detection

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('email_campaigns', '0009_sequence_trigger_event_registration'),
    ]

    operations = [
        migrations.AddField(
            model_name='emailsendlog',
            name='bounced_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='emailsendlog',
            name='bounce_type',
            field=models.CharField(
                blank=True,
                default='',
                help_text='hard | soft when bounced_at is set',
                max_length=16,
            ),
        ),
        migrations.AlterField(
            model_name='sequenceenrollment',
            name='status',
            field=models.CharField(
                choices=[
                    ('active', 'Active'),
                    ('completed', 'Completed'),
                    ('paused', 'Paused'),
                    ('unsubscribed', 'Unsubscribed'),
                    ('replied', 'Replied'),
                    ('bounced', 'Bounced'),
                    ('failed', 'Failed'),
                ],
                default='active',
                max_length=32,
            ),
        ),
    ]
