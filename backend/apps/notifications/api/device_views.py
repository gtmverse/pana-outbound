from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.notifications.models import UserDevice

_PLATFORMS = {choice for choice, _label in UserDevice.PLATFORM_CHOICES}
_TOKEN_MAX = 512


def _read_token(request):
    token = request.data.get('fcm_token') if isinstance(request.data, dict) else None
    if not isinstance(token, str):
        return None, Response(
            {'detail': 'fcm_token is required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    token = token.strip()
    if not token or len(token) > _TOKEN_MAX:
        return None, Response(
            {'detail': 'fcm_token is required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return token, None


@api_view(['POST', 'DELETE'])
@permission_classes([IsAuthenticated])
def device_registration(request):
    """
    POST   /api/v1/devices/   { fcm_token, platform }  — bind this install to the current user
    DELETE /api/v1/devices/   { fcm_token }            — drop it on logout
    """
    token, error = _read_token(request)
    if error:
        return error

    if request.method == 'DELETE':
        deleted, _ = UserDevice.objects.filter(user=request.user, fcm_token=token).delete()
        if not deleted:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)

    platform = request.data.get('platform')
    if not isinstance(platform, str) or platform.strip().lower() not in _PLATFORMS:
        return Response(
            {'detail': 'platform must be ios or android.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    platform = platform.strip().lower()

    device, _created = UserDevice.objects.update_or_create(
        fcm_token=token,
        defaults={
            'user': request.user,
            'platform': platform,
            'last_active_at': timezone.now(),
        },
    )
    return Response(
        {
            'id': str(device.id),
            'platform': device.platform,
            'last_active_at': device.last_active_at.isoformat(),
        },
        status=status.HTTP_200_OK,
    )
