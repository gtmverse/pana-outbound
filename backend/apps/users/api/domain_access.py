"""
Domain-based signup blocking and workspace access requests (approve → invite).
"""

import uuid
from datetime import timedelta

from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.users.models import User
from apps.users.services.cross_product_account import (
    PRODUCT_OLAI,
    account_product,
    cross_product_conflict,
    email_already_exists,
    events_workspace_for_email,
    product_from_payload,
)
from apps.workspaces.models import Workspace, WorkspaceAccessRequest
from apps.workspaces.services.access_request_actions import (
    approve_workspace_access_request,
    decline_workspace_access_request,
    workspace_domain_access_notification_emails,
)
from apps.workspaces.services.access_request_email import send_domain_access_request_email
from apps.workspaces.services.domain_claim import (
    domain_blocks_new_signup,
    get_claimed_workspace_for_email_domain,
)
from common.decorators import safe_ratelimit
from common.email_domain import extract_domain, is_business_email


def _domain_access_rate_ok(email: str) -> bool:
    day = timezone.now().date().isoformat()
    key = f"dar:{email.lower()}:{day}"
    try:
        n = cache.get(key, 0)
        if n >= 3:
            return False
        cache.set(key, n + 1, timeout=86400 * 2)
        return True
    except Exception:
        return True


@api_view(["POST"])
@permission_classes([AllowAny])
@safe_ratelimit(key="ip", rate="30/m", method="POST")
def signup_eligibility_view(request):
    """Lightweight check used by signup UI (optional)."""
    email = (request.data.get("email") or "").strip().lower()
    if not email or "@" not in email:
        return Response(
            {"error": "A valid email is required.", "allowed": False},
            status=status.HTTP_400_BAD_REQUEST,
        )
    product = product_from_payload(request.data)
    existing = User.objects.filter(email=email, is_signup_completed=True).first()
    if existing:
        conflict = cross_product_conflict(existing, product) if product else None
        payload = conflict or email_already_exists(existing)
        return Response(
            {
                "allowed": False,
                "is_business_domain": is_business_email(email),
                "code": payload["code"],
                "name": payload["name"],
                "workspace_name": payload["workspace_name"],
                "error": payload["error"],
            }
        )
    blocked, ws = domain_blocks_new_signup(
        email,
        events_workspace_only=product == PRODUCT_OLAI,
    )
    return Response(
        {
            "allowed": not blocked,
            "is_business_domain": is_business_email(email),
            "workspace_name": ws.name if ws else None,
            "code": "DOMAIN_CLAIMED" if blocked else None,
        }
    )


@api_view(["POST"])
@permission_classes([AllowAny])
@safe_ratelimit(key="ip", rate="10/m", method="POST")
@safe_ratelimit(key="post:email", rate="5/m", method="POST")
def domain_access_request_view(request):
    """
    Request access when signup is blocked by domain claim.
    Notifies workspace admins (per workspace settings) or auto-sends invite.
    """
    email = (request.data.get("email") or "").strip().lower()
    name = (request.data.get("name") or "").strip()

    if not email or "@" not in email:
        return Response({"error": "Valid email required."}, status=status.HTTP_400_BAD_REQUEST)

    if not is_business_email(email):
        return Response(
            {"error": "Access requests apply to company email addresses."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    dom = extract_domain(email)
    ws = events_workspace_for_email(email) or get_claimed_workspace_for_email_domain(dom)
    if not ws:
        return Response(
            {"error": "No registered workspace was found for this email domain."},
            status=status.HTTP_404_NOT_FOUND,
        )

    ws_domain = (ws.domain or "").strip().lower()
    if ws_domain and dom != ws_domain:
        return Response(
            {"error": "Email domain does not match the workspace domain."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    existing = User.objects.filter(email=email, is_signup_completed=True).first()
    if existing and account_product(existing) != PRODUCT_OLAI:
        return Response(
            {"error": "An account already exists for this email. Sign in instead."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if not getattr(settings, "RESEND_API_KEY", None):
        return Response(
            {"error": "Email is not configured (RESEND_API_KEY)."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    if not _domain_access_rate_ok(email):
        return Response(
            {"error": "Too many requests for this email. Try again tomorrow."},
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )

    owner = ws.owner
    if not owner or not owner.email:
        return Response(
            {"error": "Workspace owner email is missing; contact support."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    app_domain = getattr(settings, "APP_DOMAIN", "http://localhost:3000").rstrip("/")

    with transaction.atomic():
        req = (
            WorkspaceAccessRequest.objects.select_for_update()
            .filter(
                workspace=ws,
                requester_email=email,
                status=WorkspaceAccessRequest.STATUS_PENDING,
            )
            .first()
        )
        exp = timezone.now() + timedelta(hours=72)
        if req:
            req.requester_name = name
            req.expires_at = exp
            req.approve_token = uuid.uuid4()
            req.decline_token = uuid.uuid4()
            req.save(
                update_fields=[
                    "requester_name",
                    "expires_at",
                    "approve_token",
                    "decline_token",
                    "updated_at",
                ]
            )
        else:
            req = WorkspaceAccessRequest.objects.create(
                workspace=ws,
                requester_email=email,
                requester_name=name,
                expires_at=exp,
            )

    ws = Workspace.objects.select_related("owner").get(pk=ws.pk)

    if ws.auto_approve_domain_access_requests:
        result = approve_workspace_access_request(
            req,
            invited_by_user=owner,
            role="viewer",
        )
        if result.get("ok"):
            return Response(
                {
                    "message": "You've been invited — check your email to join the workspace.",
                    "auto_approved": True,
                },
                status=status.HTTP_201_CREATED,
            )
        return Response(
            {
                "error": result.get("error", "Automatic invite failed."),
                "detail": result.get("detail"),
                "code": result.get("code"),
                "auto_approved": False,
            },
            status=status.HTTP_502_BAD_GATEWAY,
        )

    notify_emails = workspace_domain_access_notification_emails(ws)
    if not notify_emails:
        return Response(
            {"error": "No admin email recipients are configured for this workspace."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    approve_url = f"{app_domain}/domain-access?approve_token={req.approve_token}"
    decline_url = f"{app_domain}/domain-access?decline_token={req.decline_token}"

    send_result = send_domain_access_request_email(
        admin_emails=notify_emails,
        workspace_name=ws.name,
        requester_name=name,
        requester_email=email,
        approve_url=approve_url,
        decline_url=decline_url,
    )
    if send_result.get("error"):
        return Response(
            {"error": "Failed to send notification email.", "detail": send_result.get("error")},
            status=status.HTTP_502_BAD_GATEWAY,
        )

    return Response(
        {
            "message": "Request sent. You'll hear back once your admin approves.",
            "auto_approved": False,
        },
        status=status.HTTP_201_CREATED,
    )


@api_view(["POST"])
@permission_classes([AllowAny])
@safe_ratelimit(key="ip", rate="60/m", method="POST")
def domain_access_respond_view(request):
    """Approve (sends workspace invite) or decline access request via token from email."""
    approve_raw = request.data.get("approve_token")
    decline_raw = request.data.get("decline_token")

    if bool(approve_raw) == bool(decline_raw):
        return Response(
            {"error": "Provide exactly one of approve_token or decline_token."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if approve_raw:
        try:
            token = uuid.UUID(str(approve_raw))
        except (ValueError, TypeError):
            return Response({"error": "Invalid token."}, status=status.HTTP_400_BAD_REQUEST)

        req = WorkspaceAccessRequest.objects.select_related(
            "workspace",
            "workspace__owner",
        ).filter(approve_token=token).first()
        if not req:
            return Response({"error": "Invalid token."}, status=status.HTTP_404_NOT_FOUND)

        ws = req.workspace
        owner = ws.owner
        if not owner:
            return Response(
                {"error": "Workspace owner not found."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        result = approve_workspace_access_request(
            req,
            invited_by_user=owner,
            role="viewer",
        )
        if not result.get("ok"):
            code = result.get("code", "error")
            st = status.HTTP_400_BAD_REQUEST
            if code == "expired":
                st = status.HTTP_410_GONE
            elif code in ("invite_email_failed", "no_email"):
                st = status.HTTP_502_BAD_GATEWAY
            return Response(
                {
                    "error": result.get("error"),
                    "code": code,
                    "detail": result.get("detail"),
                },
                status=st,
            )

        return Response(
            {
                "message": f"Invitation sent to {req.requester_email}. They can join using the invite email.",
                "code": "APPROVED",
            }
        )

    try:
        token = uuid.UUID(str(decline_raw))
    except (ValueError, TypeError):
        return Response({"error": "Invalid token."}, status=status.HTTP_400_BAD_REQUEST)

    req = WorkspaceAccessRequest.objects.select_related("workspace").filter(
        decline_token=token
    ).first()
    if not req:
        return Response({"error": "Invalid token."}, status=status.HTTP_404_NOT_FOUND)

    result = decline_workspace_access_request(req)
    if not result.get("ok"):
        code = result.get("code", "error")
        st = status.HTTP_410_GONE if code == "expired" else status.HTTP_400_BAD_REQUEST
        return Response({"error": result.get("error"), "code": code}, status=st)

    return Response(
        {
            "message": "Request declined. The requester has been notified.",
            "code": "DECLINED",
        }
    )
