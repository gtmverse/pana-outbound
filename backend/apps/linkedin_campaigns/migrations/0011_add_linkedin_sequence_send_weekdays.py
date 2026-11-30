from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('linkedin_campaigns', '0010_add_linkedin_daily_usage'),
    ]

    operations = [
        migrations.AddField(
            model_name='linkedinsequence',
            name='send_weekdays',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Allowed weekday integers [0..6] (Mon=0...Sun=6). Empty = Mon-Fri default.',
            ),
        ),
    ]
