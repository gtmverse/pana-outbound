"""
Dispatch registry — maps event_type strings to handler dotted paths.
Handlers are lazily imported and called by the Celery task.
"""
from importlib import import_module


NOTIFICATION_HANDLERS = {
    # Task
    'task.assigned': 'apps.notifications.handlers.task.handle_task_assigned',
    'task.status_changed': 'apps.notifications.handlers.task.handle_task_status_changed',
    # Lead
    'lead.created': 'apps.notifications.handlers.lead.handle_lead_created',
    'lead.assigned': 'apps.notifications.handlers.lead.handle_lead_assigned',
    'lead.status_changed': 'apps.notifications.handlers.lead.handle_lead_status_changed',
    'lead.follow_up_scheduled': 'apps.notifications.handlers.lead.handle_lead_follow_up_scheduled',
    'lead.follow_up_reminder': 'apps.notifications.handlers.lead.handle_lead_follow_up_reminder',
    'lead.card_scan_batch_completed': (
        'apps.notifications.handlers.lead.handle_lead_card_scan_batch_completed'
    ),
    'lead.note_mentioned': 'apps.notifications.handlers.lead.handle_lead_note_mentioned',
    # Demo Booking
    'demo_booking.created': 'apps.notifications.handlers.demo_booking.handle_demo_booking_created',
    'demo_booking.status_changed': 'apps.notifications.handlers.demo_booking.handle_demo_booking_status_changed',
    'demo_booking.note_mentioned': 'apps.notifications.handlers.demo_booking.handle_demo_booking_note_mentioned',
    # Event
    'event.updated': 'apps.notifications.handlers.event.handle_event_updated',
    'event.cancelled': 'apps.notifications.handlers.event.handle_event_cancelled',
    'event.note_mentioned': 'apps.notifications.handlers.event.handle_event_note_mentioned',
    'event.ticket_order_paid': 'apps.notifications.handlers.event.handle_ticket_order_paid',
    'event.refund_requested': 'apps.notifications.handlers.event.handle_refund_requested',
    # Expense
    'expense.created': 'apps.notifications.handlers.expense.handle_expense_created',
    'expense.status_changed': 'apps.notifications.handlers.expense.handle_expense_status_changed',
    'expense.note_mentioned': 'apps.notifications.handlers.expense.handle_expense_note_mentioned',
    'budget.note_mentioned': 'apps.notifications.handlers.expense.handle_budget_note_mentioned',
    # WhatsApp — only failures that mean nothing is getting through.
    'whatsapp.template_error': (
        'apps.notifications.handlers.whatsapp.handle_whatsapp_template_error'
    ),
    'whatsapp.config_error': (
        'apps.notifications.handlers.whatsapp.handle_whatsapp_config_error'
    ),
    # Admin / Workspace
    'admin.member_joined': 'apps.notifications.handlers.admin.handle_member_joined',
    'admin.role_changed': 'apps.notifications.handlers.admin.handle_role_changed',
}


def resolve_handler(event_type: str):
    """Return the callable handler for the given event_type, or None."""
    dotted = NOTIFICATION_HANDLERS.get(event_type)
    if not dotted:
        return None
    module_path, func_name = dotted.rsplit('.', 1)
    module = import_module(module_path)
    return getattr(module, func_name)
