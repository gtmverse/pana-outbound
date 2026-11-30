from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('linkedin_campaigns', '0011_add_linkedin_sequence_send_weekdays'),
    ]

    operations = [
        migrations.AddField(
            model_name='linkedinsequencestep',
            name='delay_minutes',
            field=models.PositiveIntegerField(default=0),
        ),
    ]
