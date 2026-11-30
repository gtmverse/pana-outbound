"""
Pana Olai plan gates.

The Olai rules apply only when both are true:

1. The workspace is an Olai workspace (``workspace_plan_segment == 'individual'``).
   Pana Outbound workspaces are never gated here.
2. Its plan is an Olai plan (Free, Starter, Pro, Team, Enterprise), i.e. the
   plan defines ``card_scans_month``. Legacy individual tiers (Lite, Pro,
   Elite, Host) keep today's behaviour.

Olai gates are product rules, so they are always enforced, whatever
``PLAN_ENFORCEMENT_MODE`` says.
"""

from __future__ import annotations

import logging

from apps.billing.entitlements.catalog import is_olai_plan
from apps.billing.entitlements.gates import GateResult, PlanGateError
from apps.billing.entitlements.resolver import get_workspace_entitlements

logger = logging.getLogger(__name__)

# Integration provider key → Olai feature key. Providers not listed here are
# not part of the Olai plans and are left alone.
OLAI_PROVIDER_FEATURES: dict[str, str] = {
    'google-calendar': 'calendar_sync',
    'microsoft-calendar': 'calendar_sync',
    'hubspot': 'crm_sync',
    'salesforce': 'crm_sync',
    'zoho-crm': 'crm_sync',
    # Other CRMs are not on the Olai pricing page; treat them as CRM (Team+).
    'pipedrive': 'crm_sync',
    'attio': 'crm_sync',
    'microsoft-dynamics-365': 'crm_sync',
    'calendly': 'calendly',
}

# Minimum Olai plan per feature, for upgrade messages.
_FEATURE_MIN_PLAN: dict[str, str] = {
    'calendar_sync': 'Starter',
    'contact_import': 'Starter',
    'export': 'Starter',
    'lead_capture_form': 'Starter',
    'custom_card_design': 'Starter',
    'pana_branding_removed': 'Starter',
    'credit_topups': 'Starter',
    'badge_scanning': 'Starter',
    'lead_source_analytics': 'Pro',
    'crm_sync': 'Team',
    'calendly': 'Team',
    'hubspot_meetings': 'Team',
    'webhooks': 'Team',
    'team_roles': 'Team',
    'lead_notifications': 'Team',
}

_FEATURE_LABELS: dict[str, str] = {
    'calendar_sync': 'Calendar sync',
    'contact_import': 'Contact import',
    'export': 'Contact export',
    'lead_capture_form': 'Lead capture form',
    'custom_card_design': 'Custom card design',
    'pana_branding_removed': 'Removing Pana branding',
    'credit_topups': 'Credit top-ups',
    'badge_scanning': 'Event badge scanning',
    'lead_source_analytics': 'Lead source analytics',
    'crm_sync': 'CRM sync',
    'calendly': 'Calendly',
    'hubspot_meetings': 'HubSpot Meetings',
    'webhooks': 'Webhooks',
    'team_roles': 'Team roles',
    'lead_notifications': 'Lead assignment and follow-up notifications',
}


def is_olai_workspace(workspace) -> bool:
    if workspace is None:
        return False
    from apps.billing.services.subscription_access import workspace_plan_segment
    from apps.users.services.plan_segment import PLAN_SEGMENT_INDIVIDUAL

    return workspace_plan_segment(workspace) == PLAN_SEGMENT_INDIVIDUAL


def olai_entitlements(workspace):
    """Entitlements when the Olai rules apply to this workspace, else None."""
    if not is_olai_workspace(workspace):
        return None
    ent = get_workspace_entitlements(workspace)
    if not is_olai_plan(ent):
        return None
    return ent


def _denied_message(feature: str, plan_label: str) -> str:
    label = _FEATURE_LABELS.get(feature, feature.replace('_', ' ').capitalize())
    min_plan = _FEATURE_MIN_PLAN.get(feature)
    if min_plan:
        return (
            f'{label} is not included in the {plan_label} plan. '
            f'Upgrade to {min_plan} or higher.'
        )
    return f'{label} is not included in the {plan_label} plan.'


def check_olai_feature(workspace, feature: str) -> GateResult:
    """Allowed unless this is an Olai workspace on an Olai plan without `feature`."""
    ent = olai_entitlements(workspace)
    if ent is None or ent.has_feature(feature):
        return GateResult(allowed=True, entitlements=ent)
    return GateResult(
        allowed=False,
        reason=_denied_message(feature, ent.label),
        code='feature_not_entitled',
        entitlements=ent,
    )


def assert_olai_feature(workspace, feature: str) -> None:
    result = check_olai_feature(workspace, feature)
    if not result.allowed:
        raise PlanGateError(
            result.code,
            result.reason,
            feature=feature,
            plan_tier=result.entitlements.plan_tier if result.entitlements else None,
        )


def assert_olai_provider(workspace, provider_key: str) -> None:
    """Gate connecting an integration provider (calendar, CRM, Calendly)."""
    feature = OLAI_PROVIDER_FEATURES.get((provider_key or '').strip().lower())
    if feature:
        assert_olai_feature(workspace, feature)


def olai_provider_gate_error(workspace_or_id, provider_key: str) -> PlanGateError | None:
    """
    For connect endpoints: the PlanGateError to return as 403, or None when allowed.

    Accepts a Workspace or its id. Fails open on lookup errors.
    """
    if (provider_key or '').strip().lower() not in OLAI_PROVIDER_FEATURES:
        return None
    try:
        workspace = workspace_or_id
        if workspace is not None and not hasattr(workspace, 'pk'):
            from apps.workspaces.models import Workspace

            workspace = Workspace.objects.filter(pk=workspace_or_id).first()
        if workspace is None:
            return None
        assert_olai_provider(workspace, provider_key)
        return None
    except PlanGateError as exc:
        return exc
    except Exception:
        logger.exception('olai_provider_gate_error failed provider=%s', provider_key)
        return None


def olai_feature_gate_error(workspace_or_id, feature: str) -> PlanGateError | None:
    """
    For API views: the PlanGateError to return as 403, or None when allowed.

    Accepts a Workspace or its id. Fails open on lookup errors.
    """
    try:
        workspace = workspace_or_id
        if workspace is not None and not hasattr(workspace, 'pk'):
            from apps.workspaces.models import Workspace

            workspace = Workspace.objects.filter(pk=workspace_or_id).first()
        if workspace is None:
            return None
        assert_olai_feature(workspace, feature)
        return None
    except PlanGateError as exc:
        return exc
    except Exception:
        logger.exception('olai_feature_gate_error failed feature=%s', feature)
        return None


def olai_feature_allowed(workspace_or_id, feature: str) -> bool:
    """
    Non-raising check for background paths (signals, sync jobs).

    Fails open: any lookup error returns True so a billing problem never
    breaks lead saves or syncs.
    """
    try:
        workspace = workspace_or_id
        if workspace is not None and not hasattr(workspace, 'pk'):
            from apps.workspaces.models import Workspace

            workspace = Workspace.objects.filter(pk=workspace_or_id).first()
        if workspace is None:
            return True
        return check_olai_feature(workspace, feature).allowed
    except Exception:
        logger.exception('olai_feature_allowed failed feature=%s', feature)
        return True
