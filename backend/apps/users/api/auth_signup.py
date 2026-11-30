# event-management/backend/apps/users/api/auth_signup.py
import logging

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework_simplejwt.tokens import RefreshToken
from django.db import transaction
from django.utils import timezone

from apps.billing.services.credits.grants import grant_signup_credits
from apps.olai_lifecycle.models import ProductSignal
from apps.olai_lifecycle.services.config import welcome_flow_live
from apps.olai_lifecycle.services.signals import record_signal
from apps.onboarding.models import OnboardingSession
from apps.users.api.profile import auth_user_payload
from apps.users.serializers.user_serializers import SignupSerializer
from apps.users.services.otp_service import send_olai_individual_welcome, send_welcome_email
from apps.users.services.audit_service import log_auth_event
from apps.users.services.plan_segment import (
    PLAN_SEGMENT_INDIVIDUAL,
    apply_plan_segment,
    resolve_plan_segment_from_signup,
)
from apps.workspaces.services.workspace_provision import (
    provision_workspace_for_user,
    resolve_company_name_for_user,
)
from apps.users.services.signup_access import (
    SIGNUP_DISABLED_MESSAGE,
    is_public_signup_allowed,
)
from apps.users.models import User
from apps.users.services.cross_product_account import (
    PRODUCT_OLAI,
    cross_product_conflict,
    email_already_exists,
    product_from_payload,
)
from apps.users.services.signup_handoff import (
    issue_signup_handoff,
    marketing_site_request,
)
from apps.workspaces.services.domain_claim import domain_blocks_new_signup
from common.decorators import safe_ratelimit

logger = logging.getLogger(__name__)


@api_view(['POST'])
@permission_classes([AllowAny])
@safe_ratelimit(key='ip', rate='5/m', method='POST')
@safe_ratelimit(key='post:email', rate='3/m', method='POST')
def signup_view(request):
    """Signup endpoint - register user."""
    access_key = (request.data.get("access_key") or "").strip()
    sales_allow = str(request.data.get("sales_allow") or "").lower() in (
        "1",
        "true",
        "yes",
    )
    if not is_public_signup_allowed(
        access_key,
        sales_allow=sales_allow,
        plan=request.data.get("plan"),
        plan_segment=request.data.get("plan_segment"),
    ):
        return Response(
            {
                "error": SIGNUP_DISABLED_MESSAGE,
                "detail": SIGNUP_DISABLED_MESSAGE,
                "code": "SIGNUP_DISABLED",
            },
            status=status.HTTP_403_FORBIDDEN,
        )

    plan_segment = resolve_plan_segment_from_signup(
        plan=request.data.get("plan"),
        plan_segment=request.data.get("plan_segment"),
        sales_allow=sales_allow,
    )
    product = product_from_payload(request.data)
    email = (request.data.get("email") or "").strip().lower()
    if email:
        existing = User.objects.filter(email=email, is_signup_completed=True).first()
        if existing:
            conflict = cross_product_conflict(existing, product) if product else None
            return Response(
                conflict or email_already_exists(existing),
                status=status.HTTP_409_CONFLICT,
            )

    serializer = SignupSerializer(
        data=request.data,
        context={
            "require_company": plan_segment != PLAN_SEGMENT_INDIVIDUAL,
        },
    )
    if serializer.is_valid():
        # Olai blocks only when this company domain already has an Events
        # workspace. A domain with no Events workspace stays open.
        blocked, ws = domain_blocks_new_signup(
            serializer.validated_data['email'],
            events_workspace_only=product == PRODUCT_OLAI,
        )
        if blocked:
            return Response(
                {
                    'error': (
                        'Your team is already on this platform. '
                        'Request access to join them.'
                    ),
                    'detail': (
                        'Your team is already on this platform. '
                        'Request access to join them.'
                    ),
                    'code': 'DOMAIN_CLAIMED',
                    'workspace_name': ws.name if ws else None,
                },
                status=status.HTTP_409_CONFLICT,
            )
        # Capture before save(): SignupSerializer.create() pops company fields.
        company_name = (
            serializer.validated_data.get("company")
            or serializer.validated_data.get("company_name")
            or ""
        ).strip()
        with transaction.atomic():
            user = serializer.save()
            workspace = None
            workspace_name = company_name or (
                resolve_company_name_for_user(user)
                if plan_segment == PLAN_SEGMENT_INDIVIDUAL
                else ""
            )
            if workspace_name:
                if company_name:
                    session, _ = OnboardingSession.objects.update_or_create(
                        user=user,
                        defaults={
                            "company_name": company_name,
                            "company_created_at": timezone.now(),
                        },
                    )
                else:
                    session, _ = OnboardingSession.objects.get_or_create(user=user)
                workspace, _ = provision_workspace_for_user(
                    user,
                    workspace_name,
                    session=session,
                    assign_domain_claim=bool(company_name),
                )
            apply_plan_segment(user, plan_segment, workspace=workspace)
            log_auth_event(user, 'login', request, {'action': 'signup'})
            if plan_segment == PLAN_SEGMENT_INDIVIDUAL:
                record_signal(user, ProductSignal.SIGNUP_COMPLETED, source='email')

        # Olai Free: add the one-time 20 credits now (no-op for other plans).
        grant_signup_credits(workspace)

        # Olai's welcome moves to the HubSpot activation email once that flow
        # is live; until then Olai gets its own welcome and Events the legacy one.
        try:
            if plan_segment == PLAN_SEGMENT_INDIVIDUAL:
                if not welcome_flow_live():
                    send_olai_individual_welcome(user, workspace=workspace)
            else:
                send_welcome_email(user.email, user.name)
        except Exception:
            logger.exception('Welcome email failed for %s; signup still succeeded', user.email)

        refresh = RefreshToken.for_user(user)
        body = {
            **auth_user_payload(user),
            'handoff_code': issue_signup_handoff(
                user_id=user.pk,
                plan_segment=plan_segment,
            ),
        }
        # The marketing site only needs the one-time code. App signup still
        # receives tokens because it signs in on the same host.
        if not marketing_site_request(request):
            body['access'] = str(refresh.access_token)
            body['refresh'] = str(refresh)
        return Response(body, status=status.HTTP_201_CREATED)
    
    # Return more detailed error information
    error_message = 'Validation failed'
    if serializer.errors:
        # Get first error message
        first_error = next(iter(serializer.errors.values()))
        if isinstance(first_error, list) and first_error:
            error_message = first_error[0]
        elif isinstance(first_error, dict):
            error_message = str(first_error)
        else:
            error_message = str(first_error)
    
    return Response({
        'error': error_message,
        'detail': error_message,
        'errors': serializer.errors
    }, status=status.HTTP_400_BAD_REQUEST)
