# event-management/backend/apps/onboarding/api/options.py
"""
GET /api/v1/onboarding/options/
Returns industries, company_sizes, and roles for onboarding and profile forms.
Public endpoint for web and mobile.
"""
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.onboarding.choices import INDUSTRIES, COMPANY_SIZES, ROLES, TARGET_REGIONS, TARGET_ROLES, TARGET_COMPANY_SIZES, PRIMARY_GOALS


@api_view(["GET"])
@permission_classes([AllowAny])
def get_options(request):
    """
    Return static option lists for onboarding and profile setup.
    Response shape:
    {
      "industries": ["Technology", ...],
      "company_sizes": ["1-10 employees", ...],
      "roles": ["Event Manager", ...]
    }
    """
    return Response({
        "industries": INDUSTRIES,
        "company_sizes": COMPANY_SIZES,
        "roles": ROLES,

        "target_regions": TARGET_REGIONS,
        "target_roles": TARGET_ROLES,
        "target_company_sizes": TARGET_COMPANY_SIZES,
        "primary_goals": PRIMARY_GOALS,
    })
