"""Handlers for task notification events."""
from apps.notifications.services import create_notification, bulk_create_notifications


def handle_task_assigned(event):
    """task.assigned — notify the assignee."""
    from apps.tasks.models import Task
    from apps.users.models import User

    p = event.payload
    task = Task.objects.select_related('workspace').get(id=p['task_id'])
    assignee = User.objects.get(id=p['assignee_id'])
    actor = User.objects.filter(id=p.get('actor_id')).first()

    create_notification(
        workspace=task.workspace,
        recipient=assignee,
        actor=actor,
        category='task',
        verb='assigned_to_you',
        title=f'New task assigned: {task.title}',
        description=p.get('description', ''),
        target_type='task',
        target_id=task.id,
        target_url=p.get('target_url', f'/events/{task.workspace_id}/tasks?taskId={task.id}'),
        idempotency_key=f'task.assigned:{task.id}:{assignee.id}',
        source_event=event,
    )


def handle_task_status_changed(event):
    """task.status_changed — notify assignee and creator."""
    from apps.tasks.models import Task
    from apps.users.models import User

    p = event.payload
    task = Task.objects.select_related('workspace').get(id=p['task_id'])
    actor = User.objects.filter(id=p.get('actor_id')).first()
    new_status = p.get('new_status', task.status)

    recipients = set()
    if task.assignee_id:
        recipients.add(task.assignee_id)
    if task.created_by_id:
        recipients.add(task.created_by_id)

    users = User.objects.filter(id__in=recipients)

    bulk_create_notifications(
        workspace=task.workspace,
        recipients=list(users),
        actor=actor,
        category='task',
        verb='status_changed',
        title=f"Task '{task.title}' marked {new_status}",
        description=p.get('description', ''),
        target_type='task',
        target_id=task.id,
        target_url=p.get('target_url', f'/events/{task.workspace_id}/tasks?taskId={task.id}'),
        idempotency_key_template=f'task.status:{task.id}:{new_status}:{{recipient_id}}',
        group_key=f'task.status:{task.id}',
        source_event=event,
    )
