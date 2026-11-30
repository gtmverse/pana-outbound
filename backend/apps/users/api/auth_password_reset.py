from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from django.contrib.auth.tokens import default_token_generator
from django.utils.http import urlsafe_base64_encode
from django.utils.encoding import force_bytes

from apps.users.models import User
from apps.users.serializers.user_serializers import PasswordResetRequestSerializer, PasswordResetConfirmSerializer
from apps.users.services.otp_service import send_password_reset_email
from apps.users.services.audit_service import log_auth_event
from common.decorators import safe_ratelimit

@api_view(['POST'])
@permission_classes([AllowAny])
@safe_ratelimit(key='ip', rate='5/m', method='POST')
def password_reset_request_view(request):
    """
    Request a password reset. Sends an email with a link.
    POST /api/auth/password-reset/request/
    """
    serializer = PasswordResetRequestSerializer(data=request.data)
    if serializer.is_valid():
        email = serializer.validated_data['email']
        user = User.objects.filter(email=email).first()
        
        if user:
            token = default_token_generator.make_token(user)
            uid = urlsafe_base64_encode(force_bytes(user.pk))
            
            # Use the combined token for simplicity or as expected by the frontend
            # The service expects just 'token' but we'll send both or a combined one
            # Standard Django uses uidb64/token.
            # Let's adjust service if needed or just send what it expects.
            
            # For now, let's send a combined token or just uid:token
            combined_token = f"{uid}:{token}"
            send_password_reset_email(email, combined_token)
            log_auth_event(user, 'password_reset_requested', request)
        else:
            # Always log and return 200 to prevent user enumeration
            log_auth_event(None, 'password_reset_requested', request, {'email': email, 'exists': False})

        return Response({
            'message': 'If an account exists with this email, you will receive a password reset link shortly.'
        }, status=status.HTTP_200_OK)
    
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

@api_view(['POST'])
@permission_classes([AllowAny])
@safe_ratelimit(key='ip', rate='5/m', method='POST')
def password_reset_confirm_view(request):
    """
    Confirm password reset with token.
    POST /api/auth/password-reset/confirm/
    """
    # The frontend is expected to send uidb64 and token separately OR we parse them
    data = request.data.copy()
    
    # If combined token was sent as 'token', split it
    if 'token' in data and ':' in data['token'] and 'uidb64' not in data:
        uidb64, token = data['token'].split(':', 1)
        data['uidb64'] = uidb64
        data['token'] = token

    serializer = PasswordResetConfirmSerializer(data=data)
    if serializer.is_valid():
        user = serializer.save()
        log_auth_event(user, 'password_reset_completed', request)
        return Response({
            'message': 'Password has been reset successfully.'
        }, status=status.HTTP_200_OK)
        
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
