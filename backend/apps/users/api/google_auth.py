from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework_simplejwt.tokens import RefreshToken
import logging

from apps.olai_lifecycle.models import ProductSignal
from apps.olai_lifecycle.services.config import welcome_flow_live
from apps.olai_lifecycle.services.signals import record_signal
from apps.users.api.profile import auth_user_payload
from apps.users.services.audit_service import log_auth_event
from apps.users.services.cross_product_account import (
    PRODUCT_EVENTS,
    PRODUCT_OLAI,
    cross_product_conflict,
    product_from_payload,
)
from apps.users.services.otp_service import send_olai_individual_welcome
from apps.users.services.google_auth_service import (
    DomainClaimedSignupError,
    PublicSignupDisabledError,
    resolve_user_from_google_claims,
)
from apps.users.services.signup_access import SIGNUP_DISABLED_MESSAGE
from apps.users.services.google_token_service import (
    GoogleTokenVerificationError,
    verify_google_id_token,
)
from common.decorators import safe_ratelimit

logger = logging.getLogger(__name__)


def _extract_id_token(request) -> str | None:
    data = request.data
    token = data.get('id_token') or data.get('idToken')
    if token:
        return token
    # Native SDK wrapper: { "type": "success", "data": { "idToken": "..." } }
    nested = data.get('data')
    if isinstance(nested, dict):
        return nested.get('idToken') or nested.get('id_token')
    return None


def _google_auth_response(request):
    """
    Verify Google ID token and return JWT tokens.

    Used by NextAuth (web) and native mobile Google Sign-In.
    Only the ID token is trusted; client-supplied user profile fields are ignored.
    """
    id_token = _extract_id_token(request)
    if not id_token:
        return Response({'error': 'ID token is required'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        claims = verify_google_id_token(id_token)
    except GoogleTokenVerificationError as exc:
        return Response({'error': exc.message}, status=exc.status_code)

    product = product_from_payload(request.data)
    try:
        user, created = resolve_user_from_google_claims(
            claims,
            skip_domain_block=product == PRODUCT_OLAI,
        )
    except DomainClaimedSignupError as exc:
        return Response(
            {
                'error': (
                    'Your team is already on this platform. '
                    'Sign in with an invited account or request access from your admin.'
                ),
                'code': 'DOMAIN_CLAIMED',
                'workspace_name': exc.workspace_name,
            },
            status=status.HTTP_409_CONFLICT,
        )
    except PublicSignupDisabledError:
        return Response(
            {
                'error': SIGNUP_DISABLED_MESSAGE,
                'detail': SIGNUP_DISABLED_MESSAGE,
                'code': 'SIGNUP_DISABLED',
            },
            status=status.HTTP_403_FORBIDDEN,
        )
    except Exception:
        logger.exception('Google authentication failed')
        return Response(
            {'error': 'An internal error occurred during authentication'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    if not created and product:
        conflict = cross_product_conflict(user, product)
        if conflict:
            return Response(conflict, status=status.HTTP_409_CONFLICT)

    log_auth_event(
        user,
        'login',
        request,
        {'method': 'google', 'action': 'signup' if created else 'login'},
    )
    if created:
        # No-op unless the new account is Olai (individual segment).
        record_signal(user, ProductSignal.SIGNUP_COMPLETED, source='google')
        # HubSpot sends Olai's welcome once that flow is live.
        if product != PRODUCT_EVENTS and not welcome_flow_live():
            try:
                send_olai_individual_welcome(user)
            except Exception:
                logger.exception(
                    'Olai welcome email failed for %s; signup still succeeded',
                    user.email,
                )

    refresh = RefreshToken.for_user(user)
    return Response(
        {
            **auth_user_payload(user),
            'access': str(refresh.access_token),
            'refresh': str(refresh),
        },
        status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
    )


@api_view(['POST'])
@permission_classes([AllowAny])
@safe_ratelimit(key='ip', rate='10/m', method='POST')
def google_auth_view(request):
    return _google_auth_response(request)


@api_view(['POST'])
@permission_classes([AllowAny])
@safe_ratelimit(key='ip', rate='10/m', method='POST')
def google_auth_mobile_view(request):
    """Alias for native apps; same verification and JWT issuance as google_auth_view."""
    return _google_auth_response(request)
