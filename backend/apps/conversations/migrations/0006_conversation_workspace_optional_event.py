"""
A conversation belongs to a workspace and may be recorded before its event is known: add
Conversation.workspace (filled from the event), make the event optional, and keep the
recording when its event is deleted.

Rolling back works only while every conversation still has an event: making the event
required again fails on rows without one.
"""
import django.db.models.deletion
from django.db import migrations, models
from django.db.models import OuterRef, Subquery


def backfill_workspace(apps, schema_editor):
    Conversation = apps.get_model('conversations', 'Conversation')
    Event = apps.get_model('events', 'Event')
    Conversation.objects.filter(workspace__isnull=True).update(
        workspace_id=Subquery(Event.objects.filter(id=OuterRef('event_id')).values('workspace_id')[:1]),
    )


class Migration(migrations.Migration):

    dependencies = [
        ('conversations', '0005_conversation_title'),
        ('workspaces', '0001_initial'),
    ]

    operations = [
        migrations.AddField(
            model_name='conversation',
            name='workspace',
            field=models.ForeignKey(
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name='conversations',
                to='workspaces.workspace',
            ),
        ),
        migrations.RunPython(backfill_workspace, migrations.RunPython.noop),
        migrations.AlterField(
            model_name='conversation',
            name='workspace',
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.CASCADE,
                related_name='conversations',
                to='workspaces.workspace',
            ),
        ),
        migrations.AlterField(
            model_name='conversation',
            name='event',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='conversations',
                to='events.event',
            ),
        ),
        migrations.AddIndex(
            model_name='conversation',
            index=models.Index(fields=['workspace', '-started_at'], name='conversatio_ws_started_idx'),
        ),
    ]
