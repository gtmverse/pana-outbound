from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.exceptions import TokenError, InvalidToken
import logging

from apps.users.models import User

logger = logging.getLogger(__name__)


@api_view(['POST'])
@permission_classes([AllowAny])
def token_refresh_view(request):
    """
    Custom token refresh view that handles invalid/stale tokens gracefully.
    Returns 401 when user doesn't exist instead of 500 error.
    """
    serializer = TokenRefreshSerializer(data=request.data)
    
    try:
        serializer.is_valid(raise_exception=True)
        return Response(serializer.validated_data, status=status.HTTP_200_OK)
    except TokenError:
        return Response({
            'error': 'Token is invalid or expired',
            'code': 'token_not_valid'
        }, status=status.HTTP_401_UNAUTHORIZED)
    except InvalidToken:
        return Response({
            'error': 'Token is invalid or expired',
            'code': 'token_not_valid'
        }, status=status.HTTP_401_UNAUTHORIZED)
    except User.DoesNotExist:
        return Response({
            'error': 'User no longer exists. Please log in again.',
            'code': 'user_not_found'
        }, status=status.HTTP_401_UNAUTHORIZED)
    except Exception:
        # Transient failures must not look like an invalid refresh token —
        # the frontend treats non-5xx refresh errors as hard logout.
        logger.exception('Token refresh failed')
        return Response({
            'error': 'Token refresh failed',
            'code': 'refresh_failed'
        }, status=status.HTTP_503_SERVICE_UNAVAILABLE)

