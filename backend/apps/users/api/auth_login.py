from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework_simplejwt.tokens import RefreshToken

from apps.users.api.profile import auth_user_payload
from apps.users.models import User
from apps.users.serializers.user_serializers import LoginSerializer
from apps.users.services.audit_service import log_auth_event
from apps.users.services.cross_product_account import (
    cross_product_conflict,
    product_from_payload,
)
from common.decorators import safe_ratelimit

@api_view(['POST'])
@permission_classes([AllowAny])
@safe_ratelimit(key='ip', rate='5/m', method='POST')
@safe_ratelimit(key='post:email', rate='3/m', method='POST')
def login_view(request):
    """Login endpoint - email + password. Always creates fresh tokens regardless of old sessions."""
    serializer = LoginSerializer(data=request.data, context={'request': request})
    if serializer.is_valid():
        user = serializer.validated_data['user']
        product = product_from_payload(request.data)
        if product:
            conflict = cross_product_conflict(user, product)
            if conflict:
                return Response(conflict, status=status.HTTP_409_CONFLICT)
        # Always create fresh tokens on login - old tokens don't interfere
        refresh = RefreshToken.for_user(user)
        log_auth_event(user, 'login', request)
        return Response({
            **auth_user_payload(user),
            'access': str(refresh.access_token),
            'refresh': str(refresh),
        }, status=status.HTTP_200_OK)
    else:
        email = request.data.get('email')
        if email:
            try:
                user = User.objects.get(email=email)
                log_auth_event(user, 'login_failed', request)
            except User.DoesNotExist:
                log_auth_event(None, 'login_failed', request, {'email': email})
        
        # Return more detailed error information
        error_message, error_code = LoginSerializer.parse_errors(serializer.errors)

        return Response({
            'error': error_message,
            'detail': error_message,
            'code': error_code,
            'errors': serializer.errors
        }, status=status.HTTP_401_UNAUTHORIZED)
