"""Helpers for a workspace's plan segment and subscription state."""

from __future__ import annotations

from apps.billing.services.stripe_service import ACTIVE_SUBSCRIPTION_STATUSES
from apps.users.services.plan_segment import PLAN_SEGMENT_TEAM


def workspace_plan_segment(workspace) -> str:
    """Effective plan_segment for a workspace. Every workspace is a team workspace."""
    return PLAN_SEGMENT_TEAM


def has_active_subscription(workspace) -> bool:
    status_val = (getattr(workspace, 'subscription_status', None) or '').strip()
    return status_val in ACTIVE_SUBSCRIPTION_STATUSES
