from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('email_campaigns', '0014_alter_sequenceenrollment_status'),
    ]

    operations = [
        migrations.AddField(
            model_name='sequenceenrollment',
            name='inbox_handled_at',
            field=models.DateTimeField(
                blank=True,
                help_text='When a rep marked this reply thread handled in Campaign Replies.',
                null=True,
            ),
        ),
        migrations.AlterField(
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
                    ('manual_reply', 'Manual reply'),
                    ('other', 'Other'),
                ],
                default='',
                max_length=32,
            ),
        ),
    ]
