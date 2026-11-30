from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('events', '0013_event_default_expense_currency'),
    ]

    operations = [
        migrations.AddField(
            model_name='event',
            name='landing_ai_chat_history',
            field=models.JSONField(blank=True, default=list),
        ),
    ]
