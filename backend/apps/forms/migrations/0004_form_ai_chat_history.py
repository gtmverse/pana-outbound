from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('forms', '0003_formsubmission_attribution'),
    ]

    operations = [
        migrations.AddField(
            model_name='form',
            name='ai_chat_history',
            field=models.JSONField(blank=True, default=list),
        ),
    ]
