"""Apollo enrichment inbound webhooks."""

import logging

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.leads.services.enrichment import apply_apollo_phone_webhook

logger = logging.getLogger(__name__)


@api_view(["POST"])
@permission_classes([AllowAny])
def apollo_phone_webhook(request, lead_id):
    """
    Apollo async phone reveal callback.
    POST /api/v1/integrations/apollo/phone-webhook/{lead_id}/
    """
    payload = request.data if isinstance(request.data, dict) else {}
    try:
        result = apply_apollo_phone_webhook(lead_id, payload)
    except Exception:
        logger.exception("Apollo phone webhook failed for lead %s", lead_id)
        return Response(
            {"status": "error"},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    return Response(result, status=status.HTTP_200_OK)
