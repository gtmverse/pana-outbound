"""Read model: customer-facing one-shot emails as Outreach automations."""

from __future__ import annotations

from typing import Any

from apps.email_campaigns.models import EmailSequence, SequenceStatus, SequenceTriggerType
from apps.emails.models import EmailTrigger

# Triggers that are customer-facing one-shots / template automations (excl. internal).
CUSTOMER_TEMPLATE_TRIGGERS = frozenset(
    {
        'lead_created',
        'lead_status_change',
        'lead_assigned',
    }
)

# Map sequence / automation trigger keys used for overlap checks.
NURTURE_OVERLAP_TRIGGERS = frozenset(
    {
        'lead_created',
        'lead_status_change',
        'lead_assigned',
    }
)


def _manage_path(kind: str, ref_id: str) -> str:
    """Frontend-relative path under the workspace (caller prefixes workspace)."""
    paths = {
        'template_trigger': '/settings/email-templates',
    }
    return paths.get(kind, '/email-campaigns?tab=transactional')


def list_outreach_automations(workspace_id) -> list[dict[str, Any]]:
    """
    Aggregate existing one-shot configs into a stable list for the Outreach hub.

    Each item is email-only for now; ``channel`` is always ``email``.
    """
    items: list[dict[str, Any]] = []

    # --- Workspace email template triggers (customer-facing) ---
    triggers = (
        EmailTrigger.objects.filter(
            template__workspace_id=workspace_id,
            template__is_active=True,
            trigger_type__in=CUSTOMER_TEMPLATE_TRIGGERS,
        )
        .select_related('template')
        .order_by('trigger_type', 'template__name')
    )
    for tr in triggers:
        items.append(
            {
                'id': f'template-trigger:{tr.id}',
                'kind': 'template_trigger',
                'name': f'{tr.get_trigger_type_display()} — {tr.template.name}',
                'description': 'Workspace email template automation',
                'trigger': tr.trigger_type,
                'channel': 'email',
                'status': 'active' if tr.is_enabled else 'paused',
                'scope_type': 'workspace',
                'scope_id': str(workspace_id),
                'scope_label': 'Workspace',
                'manage_path': _manage_path('template_trigger', str(tr.template_id)),
                'can_pause': True,
                'template_id': str(tr.template_id),
                'trigger_id': str(tr.id),
                'updated_at': None,
            }
        )

    # Sort: active first, then name
    items.sort(key=lambda x: (0 if x['status'] == 'active' else 1, x['name'].lower()))
    return items


def set_automation_paused(workspace_id, automation_id: str, *, paused: bool) -> dict[str, Any]:
    """
    Pause/resume a catalog automation by id.
    Returns the updated automation dict or raises ValueError.
    """
    if ':' not in automation_id:
        raise ValueError('Invalid automation id')
    kind, raw_id = automation_id.split(':', 1)

    if kind == 'template-trigger':
        tr = (
            EmailTrigger.objects.filter(
                id=raw_id,
                template__workspace_id=workspace_id,
            )
            .select_related('template')
            .first()
        )
        if not tr:
            raise ValueError('Trigger not found')
        tr.is_enabled = not paused
        tr.save(update_fields=['is_enabled'])
    else:
        raise ValueError(f'Unknown automation kind: {kind}')

    for item in list_outreach_automations(workspace_id):
        if item['id'] == automation_id:
            return item
    raise ValueError('Automation updated but not found in catalog')


def find_outreach_overlaps(
    workspace_id,
    *,
    trigger: str,
    scope_type: str | None = None,
    scope_id: str | None = None,
) -> list[dict[str, Any]]:
    """
    Return active automations and sequences that may fire for the same trigger/scope.

    Used to warn when creating a sequence or enabling a one-shot that would duplicate outreach.
    """
    trigger = (trigger or '').strip()
    overlaps: list[dict[str, Any]] = []

    if trigger in NURTURE_OVERLAP_TRIGGERS or trigger == 'lead_created':
        seq_trigger = trigger
        valid_seq_triggers = {c.value for c in SequenceTriggerType}
        if trigger == 'lead_created_internal':
            seq_qs = EmailSequence.objects.none()
        elif trigger not in valid_seq_triggers:
            seq_qs = EmailSequence.objects.none()
        else:
            seq_qs = EmailSequence.objects.filter(
                workspace_id=workspace_id,
                status=SequenceStatus.ACTIVE,
                trigger_type=seq_trigger,
            )

        for seq in seq_qs:
            overlaps.append(
                {
                    'type': 'sequence',
                    'id': str(seq.id),
                    'name': seq.name,
                    'trigger': seq.trigger_type,
                    'status': seq.status,
                    'manage_path': f'/email-campaigns/sequences/{seq.id}',
                }
            )

    for item in list_outreach_automations(workspace_id):
        if item['status'] != 'active':
            continue
        if item['trigger'] != trigger:
            continue
        overlaps.append(
            {
                'type': 'automation',
                'id': item['id'],
                'name': item['name'],
                'trigger': item['trigger'],
                'status': item['status'],
                'manage_path': item['manage_path'],
                'kind': item['kind'],
            }
        )

    return overlaps
