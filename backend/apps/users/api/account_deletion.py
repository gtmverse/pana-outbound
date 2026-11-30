from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework_simplejwt.tokens import RefreshToken

from apps.users.services.account_deletion import (
    build_eligibility,
    cancel_scheduled_deletion,
    schedule_account_deletion,
    send_deletion_otp,
    verify_deletion_otp,
)
from apps.users.services.audit_service import log_auth_event
from common.decorators import safe_ratelimit


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def account_deletion_eligibility_view(request):
    return Response(build_eligibility(request.user))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@safe_ratelimit(key='ip', rate='5/m', method='POST')
def account_deletion_initiate_view(request):
    """Send OTP to the authenticated user's email for deletion confirmation."""
    user = request.user
    eligibility = build_eligibility(user)
    if not eligibility['eligible']:
        return Response(
            {'error': 'Account deletion is blocked.', 'blockers': eligibility['blockers']},
            status=status.HTTP_400_BAD_REQUEST,
        )

    send_deletion_otp(user)
    log_auth_event(user, 'otp_sent', request, {'purpose': 'account_deletion'})
    return Response({
        'otp_sent': True,
        'expires_in_minutes': 10,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@safe_ratelimit(key='ip', rate='5/m', method='POST')
def account_deletion_confirm_view(request):
    """Verify OTP and typed email confirmation, then schedule deletion."""
    user = request.user
    eligibility = build_eligibility(user)
    if not eligibility['eligible']:
        return Response(
            {'error': 'Account deletion is blocked.', 'blockers': eligibility['blockers']},
            status=status.HTTP_400_BAD_REQUEST,
        )

    otp_code = (request.data.get('otp_code') or '').strip()
    confirmation = (request.data.get('confirmation') or '').strip().lower()

    if not otp_code or len(otp_code) != 6:
        return Response({'error': 'A valid 6-digit OTP code is required.'}, status=status.HTTP_400_BAD_REQUEST)

    if confirmation != user.email.strip().lower():
        return Response(
            {'error': 'Confirmation must match your account email exactly.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    otp = verify_deletion_otp(user, otp_code)
    if not otp:
        log_auth_event(user, 'otp_failed', request, {'purpose': 'account_deletion'})
        return Response({'error': 'Invalid or expired OTP code.'}, status=status.HTTP_400_BAD_REQUEST)

    otp.used = True
    otp.save(update_fields=['used'])

    original_email = user.email
    result = schedule_account_deletion(user, original_email=original_email)
    log_auth_event(user, 'account_deletion_initiated', request, {
        'scheduled_at': result['scheduled_at'],
    })

    refresh_token = request.data.get('refresh')
    if refresh_token:
        try:
            token = RefreshToken(refresh_token)
            token.blacklist()
        except Exception:
            pass

    return Response(result, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
@safe_ratelimit(key='ip', rate='10/m', method='POST')
def account_deletion_cancel_view(request):
    """Cancel a scheduled account deletion using the email cancel token."""
    cancel_token = request.data.get('cancel_token')
    if not cancel_token:
        return Response({'error': 'cancel_token is required.'}, status=status.HTTP_400_BAD_REQUEST)

    user = cancel_scheduled_deletion(cancel_token=str(cancel_token))
    if not user:
        return Response(
            {'error': 'Invalid or expired cancellation link.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    log_auth_event(user, 'account_deletion_cancelled', request)
    return Response({'message': 'Account deletion cancelled. Your account is active again.'})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def account_close_eligibility_view(request):
    """Olai close-account: active plan (Stripe / App Store / Google Play) and other blockers."""
    from apps.users.services.account_closure import build_closure_eligibility

    return Response(build_closure_eligibility(request.user))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@safe_ratelimit(key='ip', rate='5/m', method='POST')
def account_close_view(request):
    """Olai close-account: delete the user's own workspace(s) and login, with a leave reason."""
    from apps.users.services.account_closure import build_closure_eligibility, close_account

    user = request.user
    try:
        result = close_account(
            user,
            reason=str(request.data.get('reason') or ''),
            detail=str(request.data.get('detail') or ''),
        )
    except ValueError:
        return Response(
            {
                'error': 'Account deletion is blocked.',
                **build_closure_eligibility(user),
            },
            status=status.HTTP_400_BAD_REQUEST,
        )
    except PermissionError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

    log_auth_event(user, 'account_deletion_initiated', request, {
        'scheduled_at': result['scheduled_at'],
        'flow': 'olai_close_account',
    })

    refresh_token = request.data.get('refresh')
    if refresh_token:
        try:
            RefreshToken(refresh_token).blacklist()
        except Exception:
            pass

    return Response(result, status=status.HTTP_200_OK)
