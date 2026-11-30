from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('landing_pages', '0001_landing_pages_and_event_document'),
    ]

    operations = [
        migrations.AddField(
            model_name='landingpage',
            name='ai_chat_history',
            field=models.JSONField(blank=True, default=list),
        ),
    ]
