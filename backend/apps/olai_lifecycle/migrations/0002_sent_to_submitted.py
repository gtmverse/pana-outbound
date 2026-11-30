"""
Rename the send outcome from "sent" to "submitted": HubSpot accepting a form
submission is not delivery. 0001 is already applied on staging/production, so
this changes it in place rather than editing 0001.
"""

from django.db import migrations, models


def sent_to_submitted(apps, schema_editor):
    LifecycleEmailSend = apps.get_model('olai_lifecycle', 'LifecycleEmailSend')
    LifecycleEmailSend.objects.filter(status='sent').update(status='submitted')


def submitted_to_sent(apps, schema_editor):
    LifecycleEmailSend = apps.get_model('olai_lifecycle', 'LifecycleEmailSend')
    LifecycleEmailSend.objects.filter(status='submitted').update(status='sent')


class Migration(migrations.Migration):

    dependencies = [
        ('olai_lifecycle', '0001_initial'),
    ]

    operations = [
        migrations.RenameField(
            model_name='lifecycleemailsend',
            old_name='sent_at',
            new_name='submitted_at',
        ),
        migrations.AlterField(
            model_name='lifecycleemailsend',
            name='status',
            field=models.CharField(
                choices=[
                    ('pending', 'Pending'),
                    ('dispatching', 'Dispatching'),
                    ('unknown', 'Outcome unknown'),
                    ('submitted', 'Submitted to HubSpot'),
                    ('suppressed', 'Suppressed'),
                    ('failed', 'Failed'),
                ],
                default='pending',
                max_length=16,
            ),
        ),
        migrations.RunPython(sent_to_submitted, submitted_to_sent),
    ]
