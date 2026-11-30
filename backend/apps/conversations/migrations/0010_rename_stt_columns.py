"""Soniox is the only speech-to-text provider: provider-neutral column names, and help texts."""
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('conversations', '0009_remove_conversation_audio_s3_key'),
    ]

    operations = [
        migrations.RenameField(
            model_name='conversation',
            old_name='assemblyai_session_id',
            new_name='stt_session_id',
        ),
        migrations.RenameField(
            model_name='conversation',
            old_name='assemblyai_transcript_id',
            new_name='stt_transcript_id',
        ),
        migrations.AlterField(
            model_name='conversation',
            name='speaker_names',
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text='Speaker label -> display name, e.g. {"1": "Person 1", "2": "Person 2"}.',
            ),
        ),
        migrations.AlterField(
            model_name='conversationsegment',
            name='order',
            field=models.PositiveIntegerField(
                help_text='Turn order of the live transcript, or segment index of the final pass.',
            ),
        ),
    ]
