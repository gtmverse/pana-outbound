"""
Lead assignment and follow-up notifications: who may get them, and their copy.

Channels per notification (see apps.notifications.handlers.lead):

    lead assigned                      push, in-app, email
    follow-up scheduled by someone     push, in-app, email
    follow-up scheduled by assignee    push, in-app (no email)
    follow-up reminder                 push, in-app, email

Each user's Settings → Notifications → Leads choices decide: "App" for
in-app and push, "Email" for email. Unticked means not sent.

Plans: every Pana Outbound plan gets them. In Pana Olai only Team (and
Enterprise, which includes Team) does: the `lead_notifications` entitlement.
"""

from __future__ import annotations

import logging

from apps.leads.follow_up_choices import (
    NEXT_ACTION_CHOICES,
    PREFERRED_CONTACT_METHOD_CHOICES,
)
from apps.leads.services.lead_follow_up_schedule import (
    REMINDER_ONE_DAY,
    REMINDER_ONE_HOUR,
    REMINDER_THREE_DAYS,
    format_follow_up,
    format_follow_up_time,
)

logger = logging.getLogger(__name__)

LEAD_NOTIFICATIONS_FEATURE = 'lead_notifications'
LEAD_EMAIL_TEMPLATE = 'lead_notification'
FOLLOW_UP_FOCUS = 'follow-up'

_NEXT_ACTION_LABELS = dict(NEXT_ACTION_CHOICES)
_CONTACT_METHOD_LABELS = dict(PREFERRED_CONTACT_METHOD_CHOICES)


def lead_notifications_enabled(workspace) -> bool:
    """
    Plan check, on the backend, per workspace.

    Pana Outbound workspaces: always (every plan). Pana Olai workspaces: only when
    the plan includes `lead_notifications` (Team, Enterprise, or a workspace
    plan override granting it). Unlike the general Olai gate, legacy individual
    tiers are not let through. A billing lookup error fails open, so a billing
    problem never silences notifications.
    """
    from apps.billing.entitlements.olai import is_olai_workspace
    from apps.billing.entitlements.resolver import get_workspace_entitlements

    if workspace is None:
        return False
    try:
        if not is_olai_workspace(workspace):
            return True
        allowed = bool(get_workspace_entitlements(workspace).has_feature(LEAD_NOTIFICATIONS_FEATURE))
    except Exception:
        logger.exception('Lead notification plan check failed for workspace %s', workspace.pk)
        return True
    if not allowed:
        logger.info(
            'Lead notifications skipped: workspace %s plan does not include them',
            workspace.pk,
        )
    return allowed


# ── Names and links ────────────────────────────────────────────────────────


def lead_name(lead) -> str:
    return (
        (lead.display_name or '').strip()
        or f'{lead.first_name or ""} {lead.last_name or ""}'.strip()
        or (lead.email or '').strip()
        or 'a lead'
    )


def event_name(lead) -> str:
    event = lead.event if lead.event_id else None
    return ((event.name if event else '') or lead.event_name or '').strip()


def user_name(user) -> str:
    if not user:
        return ''
    return (getattr(user, 'name', '') or getattr(user, 'email', '') or '').strip()


def lead_path(lead) -> str:
    """
    In-app path to the lead (also sent to phones in push data). The web app
    opens follow-up notifications with the follow-up in view, by their verb.
    """
    return f'/events/{lead.workspace_id}/leads/{lead.slug or lead.id}'


def lead_url(workspace, lead, *, focus: str = '') -> str:
    """Absolute link to the lead on the workspace's own product (Events or Olai)."""
    from apps.notifications.notification_url import build_workspace_app_url

    path = f'/leads/{lead.slug or lead.id}'
    if focus:
        path += f'?focus={focus}'
    return build_workspace_app_url(workspace, path)


def _with_event(text: str, lead) -> str:
    """'<text> from <event>' when the lead came from an event."""
    name = event_name(lead)
    return f'{text} from {name}' if name else text


def contact_method_label(lead) -> str:
    return _CONTACT_METHOD_LABELS.get(lead.preferred_contact_method or '', '')


def next_actions_text(lead) -> str:
    parts = []
    if lead.next_action:
        parts.append(_NEXT_ACTION_LABELS.get(lead.next_action, lead.next_action.replace('_', ' ')))
    detail = (lead.detailed_next_action or '').strip()
    if detail:
        parts.append(detail)
    return ' — '.join(parts)


def product_name(workspace) -> str:
    """'Pana Olai' for Olai workspaces, otherwise 'Pana Outbound'."""
    try:
        from apps.billing.entitlements.olai import is_olai_workspace

        if workspace is not None and is_olai_workspace(workspace):
            return 'Pana Olai'
    except Exception:
        logger.exception('Product lookup failed for workspace %s', getattr(workspace, 'pk', None))
    return 'Pana Outbound'


def follow_up_sequences_url(workspace) -> str:
    from apps.notifications.notification_url import build_workspace_app_url

    return build_workspace_app_url(workspace, '/email-campaigns?tab=sequences')


def _email(*, subject: str, preview: str, intro: str, details, primary, secondary=None,
           paragraphs=(), closing: str = '', product: str = 'Pana Outbound'):
    """
    Props for the lead_notification email template. Layout, top to bottom:
    Hi <name>, intro, "Details:" lines, paragraphs, buttons, closing, sign-off.
    `**text**` in intro and paragraphs renders bold.
    """
    props = {
        'preview': preview,
        'intro': intro,
        'details': [{'label': label, 'value': value} for label, value in details if value],
        'paragraphs': list(paragraphs),
        'primary_label': primary[0],
        'primary_url': primary[1],
        'closing': closing,
        'sign_off': f'Team {product}',
    }
    if secondary:
        props['secondary_label'], props['secondary_url'] = secondary
    return {'template_id': LEAD_EMAIL_TEMPLATE, 'subject': subject, 'props': props}


def _sequence_tip(product: str) -> str:
    return (
        f'Did you know? You can set up all your follow-up sequences from within your '
        f'{product} workspace, so you never lose track of a lead again.'
    )


# ── Lead assigned ──────────────────────────────────────────────────────────


def lead_assigned_content(*, lead, workspace, recipient, actor) -> dict:
    name = lead_name(lead)
    by = user_name(actor)
    product = product_name(workspace)
    title = f'New lead assigned to you: {name}'
    in_app = _with_event(name, lead) + ' was assigned to you'
    in_app += f' by {by}.' if by else '.'
    return {
        'title': title,
        'description': in_app,
        'push_title': title,
        'push_body': _with_event(name, lead) + ' was assigned to you.',
        'channel_title': f'{name} assigned to {user_name(recipient)}',
        'email': _email(
            subject=f"Alert 👋 New lead assigned to you: {name}. What's next?",
            preview=in_app,
            intro=f'You’ve been assigned a new lead in your workspace {workspace.name} on {product}.',
            details=[
                ('Lead Name', name),
                ('Event', event_name(lead)),
                ('Assigned by', by),
            ],
            paragraphs=[
                f'Want to make sure you follow up with {name} on time?',
                f'You can set follow-up reminders on {product} for you or your teammates, '
                'and get timely alerts whenever the next conversation is due.',
            ],
            primary=('View lead', lead_url(workspace, lead)),
            secondary=('Set a follow-up reminder', lead_url(workspace, lead, focus=FOLLOW_UP_FOCUS)),
            product=product,
        ),
    }


# ── Follow-up scheduled ────────────────────────────────────────────────────


def follow_up_scheduled_content(*, lead, workspace, recipient, actor) -> dict:
    """Copy for a follow-up scheduled by someone else, or by the assignee themselves."""
    name = lead_name(lead)
    when = format_follow_up(lead)
    if actor and actor.pk == recipient.pk:
        return {
            'title': f'Follow-up scheduled: {name}',
            'description': f'You scheduled a follow-up with {_with_event(name, lead)} for {when}.',
            'push_title': f'Follow-up scheduled: {name}',
            'push_body': f'You scheduled a follow-up with {name} for {when}.',
            'email': None,  # no email when you scheduled it yourself
        }

    by = user_name(actor) or 'Someone'
    product = product_name(workspace)
    title = f'New follow-up scheduled: {name}'
    description = f'{by} scheduled a follow-up for you with {_with_event(name, lead)} for {when}.'
    return {
        'title': title,
        'description': description,
        'push_title': title,
        'push_body': f'{by} scheduled a follow-up with {name} for {when}.',
        'email': _email(
            subject=f'Alert 👋 Follow-up scheduled with {name} for {when}',
            preview=description,
            intro=(
                f'A follow-up has been scheduled for a lead assigned to you in your workspace '
                f'{workspace.name} on {product} by {by}.'
            ),
            details=[
                ('Lead Name', name),
                ('Event', event_name(lead)),
                ('Follow-up Date', when),
                ('Next steps for this lead', next_actions_text(lead)),
            ],
            paragraphs=[_sequence_tip(product)],
            primary=('View lead', lead_url(workspace, lead, focus=FOLLOW_UP_FOCUS)),
            secondary=('Build a follow-up sequence', follow_up_sequences_url(workspace)),
            closing='Go get this one!',
            product=product,
        ),
    }


# ── Reminders ──────────────────────────────────────────────────────────────


def follow_up_reminder_content(*, lead, workspace, kind: str) -> dict:
    name = lead_name(lead)
    when = format_follow_up(lead)
    at = format_follow_up_time(lead)
    method = contact_method_label(lead)
    via = f' via {method}' if method else ''
    product = product_name(workspace)

    if kind == REMINDER_ONE_HOUR:
        push_title = f'Follow-up in 1 hour: {name}'
        push_body = f'Your follow-up with {name} is due in 1 hour.'
        description = f'Heads up! Your follow-up with {name} is in 1 hour, at {at}{via}.'
        subject = _with_event(f'Reminder 👋 Follow up in 1 hour with {name}', lead)
        due = '**in 1 hour**'
    elif kind == REMINDER_THREE_DAYS:
        push_title = f'Follow-up in 3 days: {name}'
        push_body = f'Your follow-up with {name} is due in 3 days.'
        description = f'Heads up! Your follow-up with {name} is scheduled in 3 days, on {when}{via}.'
        subject = _with_event(f'Reminder 👋 Follow up in 3 days with {name}', lead)
        due = '**in 3 days**'
    else:  # REMINDER_ONE_DAY
        push_title = f'Reminder to follow up tomorrow: {name}'
        push_body = f'Your follow-up with {name} is due tomorrow.'
        if method:
            description = f'Heads up! Your follow-up with {name} is scheduled for tomorrow via {method}.'
        else:
            description = f'Heads up! Your follow-up with {name} is due tomorrow.'
        subject = _with_event(f'Reminder 👋 Follow up tomorrow with {name}', lead)
        due = 'for **tomorrow**'

    return {
        'title': f'Follow-up reminder: {name}',
        'description': description,
        'push_title': push_title,
        'push_body': push_body,
        'channel_title': f'Follow-up reminder: {name}',
        'email': _email(
            subject=subject,
            preview=description,
            intro=(
                f'Here’s a quick heads up that you have a follow-up scheduled {due} '
                f'in your workspace {workspace.name} on {product}.'
            ),
            details=[
                ('Lead Name', name),
                ('Event', event_name(lead)),
                ('Follow-up date', when),
                ('How to reach them', method),
            ],
            paragraphs=[_sequence_tip(product)],
            primary=('View lead', lead_url(workspace, lead, focus=FOLLOW_UP_FOCUS)),
            secondary=('Build a follow-up sequence', follow_up_sequences_url(workspace)),
            closing='Go get this one!',
            product=product,
        ),
    }


REMINDER_KINDS = (REMINDER_ONE_DAY, REMINDER_ONE_HOUR, REMINDER_THREE_DAYS)
