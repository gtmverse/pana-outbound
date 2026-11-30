from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework_simplejwt.tokens import RefreshToken

from apps.users.models import OTP
from apps.users.serializers.user_serializers import OTPRequestSerializer, OTPVerifySerializer, UserSerializer
from apps.users.services.otp_service import generate_otp_code, send_otp_email
from apps.users.services.audit_service import log_auth_event
from common.decorators import safe_ratelimit

@api_view(['POST'])
@permission_classes([AllowAny])
@safe_ratelimit(key='ip', rate='5/m', method='POST')
@safe_ratelimit(key='post:email', rate='3/m', method='POST')
def otp_request_view(request):
    """Request OTP endpoint."""
    serializer = OTPRequestSerializer(data=request.data)
    if serializer.is_valid():
        email = serializer.validated_data['email']
        from django.contrib.auth.hashers import make_password
        from datetime import timedelta

        otp_code = generate_otp_code()
        expires_at = timezone.now() + timedelta(minutes=10)
        hashed_code = make_password(otp_code)

        OTP.objects.create(
            email=email,
            purpose=OTP.PURPOSE_AUTH,
            code=hashed_code,
            expires_at=expires_at,
        )
        send_otp_email(email, otp_code)
        log_auth_event(None, 'otp_sent', request, {'email': email})

        return Response({
            'message': 'OTP sent to your email',
            'expires_in_minutes': 10
        }, status=status.HTTP_200_OK)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

@api_view(['POST'])
@permission_classes([AllowAny])
@safe_ratelimit(key='ip', rate='10/m', method='POST')
def otp_verify_view(request):
    """Verify OTP endpoint."""
    serializer = OTPVerifySerializer(data=request.data)
    if serializer.is_valid():
        user = serializer.validated_data['user']
        otp = serializer.validated_data['otp']
        otp.used = True
        otp.save()
        
        refresh = RefreshToken.for_user(user)
        log_auth_event(user, 'otp_verified', request)
        return Response({
            'user': UserSerializer(user).data,
            'access': str(refresh.access_token),
            'refresh': str(refresh),
        }, status=status.HTTP_200_OK)
    else:
        email = request.data.get('email')
        log_auth_event(None, 'otp_failed', request, {'email': email})
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
