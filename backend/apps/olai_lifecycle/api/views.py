"""Authenticated endpoints the Olai web app calls to report lifecycle milestones."""

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.olai_lifecycle.models import ProductSignal
from apps.olai_lifecycle.services.eligibility import (
    access_state,
    is_olai_segment,
    olai_workspace_for,
    onboarding_completed,
)
from apps.olai_lifecycle.services.signals import record_signal
from common.decorators import safe_ratelimit


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@safe_ratelimit(key='user', rate='30/m', method='POST')
def first_product_entry(request):
    """
    POST /api/v1/olai-lifecycle/first-product-entry/

    Called on an authenticated load of the main Olai product. Recorded only
    once onboarding is complete and paid access or a valid trial is active,
    so a premature or repeated call is a harmless no-op.
    """
    user = request.user
    if not is_olai_segment(user):
        return Response({'recorded': False, 'reason': 'not_olai'})
    if not onboarding_completed(user):
        return Response({'recorded': False, 'reason': 'onboarding_incomplete'})
    if not access_state(olai_workspace_for(user)).active:
        return Response({'recorded': False, 'reason': 'no_access'})
    signal = record_signal(user, ProductSignal.FIRST_PRODUCT_ENTRY, source='web')
    return Response({'recorded': signal is not None})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@safe_ratelimit(key='user', rate='30/m', method='POST')
def onboarding_progress(request):
    """
    POST /api/v1/olai-lifecycle/onboarding-progress/  {"step": "card_done"}

    The Olai card step is kept client-side until payment; this tells the
    backend it was finished (or skipped) so a reminder links to payment.
    """
    if request.data.get('step') != 'card_done':
        return Response({'error': 'Unknown step'}, status=status.HTTP_400_BAD_REQUEST)
    signal = record_signal(request.user, ProductSignal.ONBOARDING_CARD_STEP_DONE, source='web')
    return Response({'recorded': signal is not None})
