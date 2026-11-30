from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('email_campaigns', '0010_sendlog_bounce_tracking'),
    ]

    operations = [
        migrations.AddField(
            model_name='emailsequence',
            name='send_weekdays',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Allowed send weekdays as Python weekday ints (Mon=0 … Sun=6)',
            ),
        ),
    ]
