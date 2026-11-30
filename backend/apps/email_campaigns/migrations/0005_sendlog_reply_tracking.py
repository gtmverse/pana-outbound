# Generated manually for analytics + reply-to-stop

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('email_campaigns', '0004_campaign_sender_pool'),
    ]

    operations = [
        migrations.AddField(
            model_name='emailsendlog',
            name='provider_thread_id',
            field=models.CharField(blank=True, default='', max_length=255),
        ),
        migrations.AddField(
            model_name='emailsendlog',
            name='mime_message_id',
            field=models.CharField(blank=True, default='', max_length=255),
        ),
        migrations.AddField(
            model_name='emailsendlog',
            name='replied_at',
            field=models.DateTimeField(blank=True, null=True),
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
                    ('failed', 'Failed'),
                ],
                default='active',
                max_length=32,
            ),
        ),
    ]
