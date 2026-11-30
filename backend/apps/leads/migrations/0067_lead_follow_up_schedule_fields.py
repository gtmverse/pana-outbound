from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('leads', '0066_lead_source_ticket'),
    ]

    operations = [
        migrations.AddField(
            model_name='lead',
            name='follow_up_has_time',
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name='lead',
            name='follow_up_timezone',
            field=models.CharField(blank=True, default='', max_length=64),
        ),
        migrations.AddField(
            model_name='lead',
            name='follow_up_scheduled_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
