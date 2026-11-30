"""Handlers for expense notification events."""
from apps.notifications.handlers.mentions import format_mentioned_names
from apps.notifications.services import create_notification, bulk_create_notifications


def _get_finance_and_admins(workspace):
    from apps.workspaces.models import WorkspaceMembership
    return [
        m.user for m in WorkspaceMembership.objects.filter(
            workspace=workspace,
            is_active=True,
            role__in=['admin', 'finance'],
            user__isnull=False,
        ).select_related('user')
    ]


def handle_expense_created(event):
    """expense.created — notify admins + finance role members."""
    from apps.expenses.models import Expense
    from apps.users.models import User

    p = event.payload
    expense = Expense.objects.get(id=p['expense_id'])
    actor = User.objects.filter(id=p.get('actor_id')).first()
    title_str = p.get('expense_title', '') or str(expense.id)

    recipients = _get_finance_and_admins(event.workspace)

    bulk_create_notifications(
        workspace=event.workspace,
        recipients=recipients,
        actor=actor,
        category='expense',
        verb='created',
        title=f'New expense submitted: {title_str}',
        target_type='expense',
        target_id=expense.id,
        target_url=p.get('target_url', f'/expenses/{expense.id}'),
        idempotency_key_template=f'expense.created:{expense.id}:{{recipient_id}}',
        source_event=event,
    )


def handle_expense_status_changed(event):
    """expense.status_changed — notify the expense creator."""
    from apps.expenses.models import Expense
    from apps.users.models import User

    p = event.payload
    expense = Expense.objects.get(id=p['expense_id'])
    new_status = p.get('new_status', '')
    actor = User.objects.filter(id=p.get('actor_id')).first()
    title_str = p.get('expense_title', '') or str(expense.id)

    if not expense.created_by_id:
        return

    creator = User.objects.filter(id=expense.created_by_id).first()
    if not creator:
        return

    create_notification(
        workspace=event.workspace,
        recipient=creator,
        actor=actor,
        category='expense',
        verb='status_changed',
        title=f'Expense {new_status}: {title_str}',
        target_type='expense',
        target_id=expense.id,
        target_url=p.get('target_url', f'/expenses/{expense.id}'),
        idempotency_key=f'expense.status:{expense.id}:{new_status}',
        group_key=f'expense.status:{expense.id}',
        source_event=event,
    )


def handle_expense_note_mentioned(event):
    """expense.note_mentioned — notify mentioned workspace members."""
    from apps.users.models import User

    p = event.payload or {}
    mentioned_ids = p.get('mentioned_user_ids') or []
    if not mentioned_ids:
        return

    actor = User.objects.filter(id=p.get('actor_id')).first()
    recipients = list(User.objects.filter(id__in=mentioned_ids))
    if not recipients:
        return

    expense_title = p.get('expense_title') or 'an expense'
    actor_name = (actor.name or actor.email) if actor else 'Someone'
    mentioned_names = format_mentioned_names(recipients)
    preview = p.get('body_preview') or ''
    expense_id = p.get('expense_id')

    bulk_create_notifications(
        workspace=event.workspace,
        recipients=recipients,
        actor=actor,
        category='expense',
        verb='mentioned_you',
        title=f'{actor_name} mentioned you on expense {expense_title}',
        channel_title=(
            f'{actor_name} mentioned {mentioned_names} on expense {expense_title}'
        ),
        description=preview,
        target_type='expense',
        target_id=expense_id,
        target_url=p.get('target_url', f'/expenses/{expense_id}'),
        idempotency_key_template=(
            f'expense.note_mentioned:{p.get("note_id")}:{{recipient_id}}'
        ),
        source_event=event,
    )


def handle_budget_note_mentioned(event):
    """budget.note_mentioned — notify mentioned workspace members."""
    from apps.users.models import User

    p = event.payload or {}
    mentioned_ids = p.get('mentioned_user_ids') or []
    if not mentioned_ids:
        return

    actor = User.objects.filter(id=p.get('actor_id')).first()
    recipients = list(User.objects.filter(id__in=mentioned_ids))
    if not recipients:
        return

    budget_title = p.get('budget_title') or 'a budget'
    actor_name = (actor.name or actor.email) if actor else 'Someone'
    mentioned_names = format_mentioned_names(recipients)
    preview = p.get('body_preview') or ''
    budget_id = p.get('budget_id')

    bulk_create_notifications(
        workspace=event.workspace,
        recipients=recipients,
        actor=actor,
        category='expense',
        verb='mentioned_you',
        title=f'{actor_name} mentioned you on budget {budget_title}',
        channel_title=(
            f'{actor_name} mentioned {mentioned_names} on budget {budget_title}'
        ),
        description=preview,
        target_type='budget',
        target_id=budget_id,
        target_url=p.get(
            'target_url',
            f'/expenses/budgets/{budget_id}' if budget_id else '/expenses',
        ),
        idempotency_key_template=(
            f'budget.note_mentioned:{p.get("note_id")}:{{recipient_id}}'
        ),
        source_event=event,
    )
