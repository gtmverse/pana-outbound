from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from common.email_domain import is_business_email, suggest_company_name_from_email


@api_view(["GET"])
@permission_classes([AllowAny])
def suggest_company_from_email(request):
    """
    Suggest a company display name from an email address (signup auto-fill).

    GET /api/v1/onboarding/suggest-company/?email=john@acme.com
    """
    email = (request.query_params.get("email") or "").strip().lower()
    if not email or "@" not in email:
        return Response(
            {"suggestion": None, "is_business_email": False},
        )

    business = is_business_email(email)
    suggestion = suggest_company_name_from_email(email) if business else None
    return Response(
        {
            "suggestion": suggestion,
            "is_business_email": business,
        }
    )
