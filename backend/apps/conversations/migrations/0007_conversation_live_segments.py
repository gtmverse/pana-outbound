"""Keep the live preview's turns after the post-session pass replaces the segments. Old rows get []."""
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('conversations', '0006_conversation_workspace_optional_event'),
    ]

    operations = [
        migrations.AddField(
            model_name='conversation',
            name='live_segments',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text="The live preview's turns as the phone showed them (order, speaker, text, start/end ms), "
                          "kept after the post-session pass replaces the segments, for comparing the two.",
            ),
        ),
    ]
