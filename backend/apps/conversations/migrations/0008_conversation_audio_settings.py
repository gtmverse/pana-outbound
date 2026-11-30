"""How each recording's audio was captured (sample rate, mic noise mode, measured room level). Old rows get {}."""
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('conversations', '0007_conversation_live_segments'),
    ]

    operations = [
        migrations.AddField(
            model_name='conversation',
            name='audio_settings',
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text="How the audio was captured, for tuning: sample_rate, the microphone noise mode setting and "
                          "threshold, the room level the page measured at Start and whether noise suppression was on.",
            ),
        ),
    ]
