"""Workspace developer API: webhook event types aligned with notification emitters."""

WEBHOOK_EVENT_TYPES = [
    ('lead.created', 'Lead created'),
    ('lead.assigned', 'Lead assigned'),
    ('lead.status_changed', 'Lead status changed'),
    ('lead.updated', 'Lead updated'),
    ('event.updated', 'Event updated'),
    ('event.cancelled', 'Event cancelled'),
    ('demo_booking.created', 'Demo booking created'),
    ('demo_booking.status_changed', 'Demo booking status changed'),
    ('demo_booking.updated', 'Demo booking updated'),
    ('expense.created', 'Expense created'),
    ('expense.status_changed', 'Expense status changed'),
    ('expense.submitted', 'Expense submitted'),
    ('task.assigned', 'Task assigned'),
    ('task.status_changed', 'Task status changed'),
    ('admin.member_joined', 'Member joined workspace'),
    ('admin.role_changed', 'Member role changed'),
    ('whatsapp.template_error', 'WhatsApp template rejected'),
    ('whatsapp.config_error', 'WhatsApp credentials rejected'),
]

WEBHOOK_EVENT_TYPE_SET = {code for code, _ in WEBHOOK_EVENT_TYPES}

# Subscriptions may use friendly aliases; map emitted types to subscription keys.
WEBHOOK_EVENT_ALIASES = {
    'lead.status_changed': ['lead.updated'],
    'lead.assigned': ['lead.updated'],
    'demo_booking.status_changed': ['demo_booking.updated'],
    'expense.created': ['expense.submitted'],
    'expense.status_changed': ['expense.submitted'],
}
