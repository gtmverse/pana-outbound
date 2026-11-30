import logging

from django.apps import apps

from common.email_domain import extract_domain, is_business_email, is_consumer_or_disposable_domain

logger = logging.getLogger(__name__)


def has_pending_workspace_invitation(email: str) -> bool:
    """True if this email has an outstanding workspace invite (signup should not be domain-blocked)."""
    if not email:
        return False
    e = email.strip().lower()
    User = apps.get_model("users", "User")
    WorkspaceMembership = apps.get_model("workspaces", "WorkspaceMembership")
    if WorkspaceMembership.objects.filter(
        invited_email__iexact=e,
        invite_token__isnull=False,
        is_active=False,
    ).exists():
        return True
    user = User.objects.filter(email=e).first()
    if user and WorkspaceMembership.objects.filter(
        user=user,
        invite_token__isnull=False,
        is_active=False,
    ).exists():
        return True
    return False


def owner_completed_onboarding(user) -> bool:
    OnboardingSession = apps.get_model("onboarding", "OnboardingSession")
    return OnboardingSession.objects.filter(user=user, is_completed=True).exists()


def get_claimed_workspace_for_email_domain(domain: str):
    """
    Workspace that has claimed this email domain for signup blocking.

    Only counts when the workspace owner has finished onboarding (session completed).
    """
    if not domain:
        return None
    d = domain.strip().lower()
    Workspace = apps.get_model("workspaces", "Workspace")
    qs = Workspace.objects.filter(domain__iexact=d).exclude(
        domain__isnull=True
    ).exclude(domain="").select_related("owner")
    for ws in qs:
        if not ws.owner_id:
            continue
        if owner_completed_onboarding(ws.owner):
            return ws
    return None


def domain_blocks_new_signup(email: str, *, events_workspace_only: bool = False):
    """
    Returns (blocked: bool, workspace_or_none).

    Only business emails can be blocked. Consumer/disposable never blocked here.
    ``events_workspace_only`` limits the block to a claimed team workspace, so
    Olai signup stays open when the domain has no Events workspace.
    """
    if has_pending_workspace_invitation(email):
        return False, None
    if not is_business_email(email):
        return False, None
    dom = extract_domain(email)
    ws = get_claimed_workspace_for_email_domain(dom)
    if ws is None:
        return False, None
    if events_workspace_only and getattr(ws, "plan_segment", None) != "team":
        return False, None
    return True, ws


def assign_workspace_domain_claim(workspace, owner):
    """
    After onboarding (or signup workspace creation), attach email domain to workspace
    for business owners only. Skips if domain already taken by another workspace.
    """
    if not workspace or not owner:
        return
    dom = extract_domain(owner.email)
    if not dom or is_consumer_or_disposable_domain(dom):
        return
    if workspace.domain:
        return

    Workspace = apps.get_model("workspaces", "Workspace")
    conflict = (
        Workspace.objects.filter(domain__iexact=dom)
        .exclude(pk=workspace.pk)
        .exists()
    )
    if conflict:
        logger.warning(
            "Skipping workspace domain claim %s — already used by another workspace",
            dom,
        )
        return

    workspace.domain = dom
    workspace.save(update_fields=["domain"])
