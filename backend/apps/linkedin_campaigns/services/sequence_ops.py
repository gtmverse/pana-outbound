import json

from django.db import transaction

from apps.linkedin_campaigns.models import (
    LinkedInSequence,
    LinkedInSequenceStatus,
    LinkedInSequenceStep,
)

STEP_COPY_FIELDS = (
    'node_id',
    'step_order',
    'step_type',
    'delay_days',
    'delay_hours',
    'delay_minutes',
    'action_type',
    'condition_type',
    'message_text',
    'send_note',
    'configured_at',
    'scheduled_at',
    'timezone',
    'send_time',
    'schedule_days',
    'is_enabled',
)


@transaction.atomic
def duplicate_sequence(sequence: LinkedInSequence, *, user=None) -> LinkedInSequence:
    """
    Clone a LinkedIn campaign into draft with its steps, branches, senders and schedule.
    Does not copy enrollments or send history.
    """
    clone = LinkedInSequence.objects.create(
        workspace_id=sequence.workspace_id,
        name=f'{sequence.name} (copy)',
        description=sequence.description or '',
        status=LinkedInSequenceStatus.DRAFT,
        sender_connection=sequence.sender_connection,
        sender_pool=list(sequence.sender_pool or []),
        trigger_type=sequence.trigger_type,
        trigger_conditions=dict(sequence.trigger_conditions or {}),
        send_window_start=sequence.send_window_start,
        send_window_end=sequence.send_window_end,
        send_weekdays=list(sequence.send_weekdays or []),
        send_days=list(sequence.send_days or []),
        timezone=sequence.timezone or 'UTC',
        daily_limit=sequence.daily_limit,
        start_date=sequence.start_date,
        end_date=sequence.end_date,
        min_delay_minutes=sequence.min_delay_minutes,
        max_delay_minutes=sequence.max_delay_minutes,
        stop_on_reply=sequence.stop_on_reply,
        require_consent=bool(sequence.require_consent),
        created_by=user or sequence.created_by,
    )

    steps = list(sequence.steps.all().order_by('step_order', 'created_at'))
    new_by_old = {
        step.id: LinkedInSequenceStep.objects.create(
            sequence=clone, **{field: getattr(step, field) for field in STEP_COPY_FIELDS},
        )
        for step in steps
    }
    for old in steps:
        new = new_by_old[old.id]
        new.next_step_yes = new_by_old.get(old.next_step_yes_id)
        new.next_step_no = new_by_old.get(old.next_step_no_id)
        if new.next_step_yes_id or new.next_step_no_id:
            new.save(update_fields=['next_step_yes', 'next_step_no', 'updated_at'])

    # The builder keys saved steps by their id, so point the copied graph at the new steps.
    graph_json = json.dumps(sequence.dag_graph or {})
    for old_id, new in new_by_old.items():
        graph_json = graph_json.replace(str(old_id), str(new.id))
    clone.dag_graph = json.loads(graph_json)
    clone.save(update_fields=['dag_graph', 'updated_at'])
    return clone
