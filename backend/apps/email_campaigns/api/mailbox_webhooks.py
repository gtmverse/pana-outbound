"""Public webhooks for Gmail Pub/Sub and Outlook Graph mailbox push."""

from __future__ import annotations

import logging

from django.http import HttpResponse
from django.views.decorators.csrf import csrf_exempt
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.email_campaigns.services.mailbox_push import (
    handle_gmail_pubsub_push,
    handle_outlook_notifications,
    verify_webhook_token,
)

logger = logging.getLogger(__name__)


def _token_ok(request) -> bool:
    return verify_webhook_token(request.query_params.get('token') or request.GET.get('token'))


@csrf_exempt
@api_view(['POST'])
@permission_classes([AllowAny])
def gmail_pubsub_webhook(request):
    if not _token_ok(request):
        return Response({'error': 'unauthorized'}, status=status.HTTP_401_UNAUTHORIZED)
    try:
        result = handle_gmail_pubsub_push(request.data or {})
    except Exception:
        logger.exception('Gmail Pub/Sub webhook failed')
        # Ack to avoid endless Pub/Sub retries on app bugs; logs capture the error.
        return Response({'status': 'error'}, status=status.HTTP_200_OK)
    return Response(result, status=status.HTTP_200_OK)


@csrf_exempt
@api_view(['POST', 'GET'])
@permission_classes([AllowAny])
def outlook_graph_webhook(request):
    # Graph subscription validation handshake.
    validation_token = request.query_params.get('validationToken') or request.GET.get(
        'validationToken'
    )
    if validation_token:
        return HttpResponse(
            validation_token,
            content_type='text/plain',
            status=200,
        )

    if not _token_ok(request):
        return Response({'error': 'unauthorized'}, status=status.HTTP_401_UNAUTHORIZED)

    try:
        result = handle_outlook_notifications(request.data or {})
    except Exception:
        logger.exception('Outlook Graph webhook failed')
        return Response({'status': 'error'}, status=status.HTTP_200_OK)
    return Response(result, status=status.HTTP_200_OK)
