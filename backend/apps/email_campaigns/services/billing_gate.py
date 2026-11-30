"""Billing gate for email campaign features."""

from __future__ import annotations

from django.conf import settings

from apps.workspaces.models import Workspace


def workspace_has_email_campaigns_access(workspace: Workspace) -> bool:
    """
    Return True if the workspace may use email campaigns APIs.

    Plan gating is off by default. Product visibility is controlled by the
    frontend env ``NEXT_PUBLIC_EMAIL_CAMPAIGNS_ENABLED``. Set
    ``EMAIL_CAMPAIGNS_ENFORCE_PLAN=true`` when plan checks should apply
    (``EMAIL_CAMPAIGNS_OPEN_TO_ALL`` still bypasses).

    Uses the entitlements resolver (`email_campaigns` / team campaign hub)
    rather than string-matching Stripe price ids.
    """
    if not getattr(settings, 'EMAIL_CAMPAIGNS_ENFORCE_PLAN', False):
        return True
    if getattr(settings, 'EMAIL_CAMPAIGNS_OPEN_TO_ALL', False):
        return True
    if getattr(settings, 'DEBUG', False):
        return True

    from apps.billing.entitlements import get_workspace_entitlements

    ent = get_workspace_entitlements(workspace)
    return ent.has_feature('email_campaigns') or ent.has_feature('campaign_hub')
