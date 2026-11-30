from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('notifications', '0007_userdevice'),
        ('workspaces', '__first__'),
    ]

    operations = [
        migrations.AddField(
            model_name='notificationevent',
            name='idempotency_key',
            field=models.CharField(blank=True, default='', max_length=300),
        ),
        migrations.AddConstraint(
            model_name='notificationevent',
            constraint=models.UniqueConstraint(
                condition=models.Q(('idempotency_key__gt', '')),
                fields=('workspace', 'idempotency_key'),
                name='notif_event_dedup_unique',
            ),
        ),
    ]
