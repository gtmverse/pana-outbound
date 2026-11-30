"""
Bridge workspace EmailTemplate rows to React Email platform templates.
"""
from __future__ import annotations

from typing import Any, Callable, Dict, Optional

from apps.emails.models import EmailTemplate
from apps.emails.services.template_service import EmailTemplateService
from common.platform_email import send_platform_email

# Fallback when is_default=True but platform_template_id was not backfilled.
DEFAULT_TRIGGER_PLATFORM: Dict[str, str] = {
    'lead_created': 'lead_created',
    'lead_created_internal': 'lead_created_internal',
    'lead_assigned': 'lead_assigned',
    'lead_status_change': 'lead_status_change',
}

PropsBuilder = Callable[[Dict[str, Any]], Dict[str, Any]]


def _s(ctx: Dict[str, Any], key: str, fallback: str = '') -> str:
    value = ctx.get(key)
    if value is None:
        return fallback
    return str(value)


def _props_lead_created(ctx: Dict[str, Any]) -> Dict[str, Any]:
    return {
        'lead_name': _s(ctx, 'lead_name'),
        'company_name': _s(ctx, 'company_name'),
        'lead_source': _s(ctx, 'lead_source'),
        'sender_name': _s(ctx, 'sender_name') or _s(ctx, 'team_member_name'),
    }


def _props_lead_created_internal(ctx: Dict[str, Any]) -> Dict[str, Any]:
    return {
        'workspace_name': _s(ctx, 'workspace_name'),
        'lead_name': _s(ctx, 'lead_name'),
        'lead_email': _s(ctx, 'lead_email'),
        'lead_phone': _s(ctx, 'lead_phone'),
        'lead_company': _s(ctx, 'lead_company'),
        'lead_source': _s(ctx, 'lead_source'),
        'event_name': _s(ctx, 'event_name'),
        'team_member_name': _s(ctx, 'team_member_name'),
        'assigned_to_name': _s(ctx, 'assigned_to_name'),
        'lead_url': _s(ctx, 'lead_url'),
    }


def _props_lead_assigned(ctx: Dict[str, Any]) -> Dict[str, Any]:
    return {
        'lead_name': _s(ctx, 'lead_name'),
        'company_name': _s(ctx, 'company_name'),
        'assigned_to': _s(ctx, 'assigned_to'),
    }


def _props_lead_status_change(ctx: Dict[str, Any]) -> Dict[str, Any]:
    return {
        'lead_name': _s(ctx, 'lead_name'),
        'lead_status': _s(ctx, 'lead_status'),
        'company_name': _s(ctx, 'company_name'),
    }


PLATFORM_PROPS_BUILDERS: Dict[str, PropsBuilder] = {
    'lead_created': _props_lead_created,
    'lead_created_internal': _props_lead_created_internal,
    'lead_assigned': _props_lead_assigned,
    'lead_status_change': _props_lead_status_change,
}


def resolve_platform_template_id(
    template: EmailTemplate,
    trigger_type: Optional[str] = None,
) -> Optional[str]:
    """Return platform template id when this row should use React Email."""
    explicit = (getattr(template, 'platform_template_id', None) or '').strip()
    if explicit:
        return explicit
    if template.is_default and trigger_type:
        return DEFAULT_TRIGGER_PLATFORM.get(trigger_type)
    return None


def build_platform_props(platform_template_id: str, context: Dict[str, Any]) -> Dict[str, Any]:
    builder = PLATFORM_PROPS_BUILDERS.get(platform_template_id)
    if not builder:
        return dict(context)
    return builder(context)


def send_workspace_template_email(
    template: EmailTemplate,
    to_email: str,
    context: Dict[str, Any],
    *,
    trigger_type: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Send using React Email when platform_template_id is set; otherwise legacy HTML.
    Subject always comes from the workspace template (with {variable} substitution).
    """
    platform_id = resolve_platform_template_id(template, trigger_type)
    if not platform_id:
        return EmailTemplateService.send_template_email(
            template=template,
            to_email=to_email,
            context=context,
        )

    if not template.is_active:
        return {'id': None, 'error': 'Template is inactive'}

    rendered = EmailTemplateService.render_template(template, context)
    props = build_platform_props(platform_id, context)
    return send_platform_email(
        platform_id,
        to_email,
        props,
        subject=rendered['subject'],
    )
