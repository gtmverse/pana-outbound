"""Helpers for whether a workspace may use the product without paying."""

from __future__ import annotations

from apps.billing.services.stripe_service import ACTIVE_SUBSCRIPTION_STATUSES
from apps.users.services.plan_segment import (
    PLAN_SEGMENT_INDIVIDUAL,
    PLAN_SEGMENT_TEAM,
    get_plan_segment_from_metadata,
    normalize_plan_segment,
)


def workspace_plan_segment(workspace) -> str:
    """
    Effective plan_segment for a workspace.

    Explicit signup/sync metadata wins. The column alone may be the schema
    default ``individual`` for pre-segment (legacy) workspaces — treat that as
    unset and default to team. New individual signups always write metadata.
    """
    if workspace is None:
        return PLAN_SEGMENT_TEAM
    md = get_plan_segment_from_metadata(getattr(workspace, 'metadata', None))
    if md:
        return md
    col = normalize_plan_segment(getattr(workspace, 'plan_segment', None))
    if col == PLAN_SEGMENT_TEAM:
        return PLAN_SEGMENT_TEAM
    # Unset / schema-default individual without explicit metadata → team
    return PLAN_SEGMENT_TEAM


def has_active_subscription(workspace) -> bool:
    status_val = (getattr(workspace, 'subscription_status', None) or '').strip()
    return status_val in ACTIVE_SUBSCRIPTION_STATUSES


def individual_requires_subscription(workspace) -> bool:
    """
    True when this workspace is individual and has no active Stripe subscription.

    Team workspaces are never gated here (team paywall is deferred).
    """
    if workspace is None:
        return False
    if workspace_plan_segment(workspace) != PLAN_SEGMENT_INDIVIDUAL:
        return False
    # Pana Olai Free plan: when enabled, unpaid workspaces stay on Free
    # (10 card scans, 20 one-time credits) instead of hitting the paywall.
    from django.conf import settings

    if getattr(settings, 'OLAI_FREE_PLAN_ENABLED', False):
        return False
    return not has_active_subscription(workspace)
