"""Redeem a signup handoff code for an app session."""

from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework_simplejwt.tokens import RefreshToken

from apps.users.api.profile import auth_user_payload
from apps.users.services.audit_service import log_auth_event
from apps.users.services.signup_handoff import redeem_signup_handoff
from common.decorators import safe_ratelimit

User = get_user_model()

_INVALID = {
    "error": "This sign-in link is invalid or has expired.",
    "detail": "This sign-in link is invalid or has expired.",
    "code": "HANDOFF_INVALID",
}
_WRONG_APP = {
    "error": "This account should continue in the other app.",
    "detail": "This account should continue in the other app.",
    "code": "HANDOFF_WRONG_APP",
}


@api_view(["POST"])
@permission_classes([AllowAny])
@safe_ratelimit(key="ip", rate="10/m", method="POST")
def handoff_redeem_view(request):
    """Exchange a single-use signup code for the same payload as login."""
    code = request.data.get("code")
    app = (request.data.get("app") or "").strip().lower()
    payload, error_code = redeem_signup_handoff(code, app=app)
    if error_code == "HANDOFF_WRONG_APP":
        return Response(_WRONG_APP, status=status.HTTP_409_CONFLICT)
    if error_code or not payload:
        return Response(_INVALID, status=status.HTTP_400_BAD_REQUEST)

    user = User.objects.filter(pk=payload["user_id"]).first()
    if user is None:
        return Response(_INVALID, status=status.HTTP_400_BAD_REQUEST)

    refresh = RefreshToken.for_user(user)
    log_auth_event(user, "login", request, {"action": "signup_handoff"})
    return Response(
        {
            **auth_user_payload(user),
            "access": str(refresh.access_token),
            "refresh": str(refresh),
        },
        status=status.HTTP_200_OK,
    )
