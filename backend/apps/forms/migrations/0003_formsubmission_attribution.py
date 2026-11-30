# Generated manually

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('forms', '0002_formsubmission_is_spam'),
    ]

    operations = [
        migrations.AddField(
            model_name='formsubmission',
            name='attribution',
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
