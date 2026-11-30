from django.db import migrations, models


def apply_daily_send_limit_policy(apps, schema_editor):
    """Move untouched old defaults to 30, and cap anything above 80."""
    MailboxConnection = apps.get_model('email_campaigns', 'MailboxConnection')
    MailboxConnection.objects.filter(daily_send_limit=500).update(daily_send_limit=30)
    MailboxConnection.objects.filter(daily_send_limit__gt=80).update(daily_send_limit=80)


class Migration(migrations.Migration):

    dependencies = [
        ('email_campaigns', '0015_sequenceenrollment_inbox_handled_at'),
    ]

    operations = [
        migrations.AlterField(
            model_name='mailboxconnection',
            name='daily_send_limit',
            field=models.PositiveIntegerField(default=30),
        ),
        migrations.RunPython(apply_daily_send_limit_policy, migrations.RunPython.noop),
    ]
