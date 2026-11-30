"""
Invitation acceptance endpoints.

Handles accepting workspace invitations for both:
- Existing registered users
- New users who need to sign up
"""
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework_simplejwt.tokens import RefreshToken
from django.db import transaction
from django.utils import timezone

from apps.users.models import User
from apps.users.serializers.user_serializers import SignupSerializer, UserSerializer
from apps.users.services.invite_errors import (
    InviteErrorCode,
    invite_already_member_response,
    invite_already_used_response,
    invite_email_mismatch_response,
    invite_not_found_response,
    invite_seat_limit_response,
    invite_token_required_response,
    parse_invite_token,
    workspace_scheduled_for_deletion_response,
)
from apps.users.services.audit_service import log_auth_event
from apps.users.services.otp_service import send_welcome_email
from apps.platform.services.workspace_provision import apply_provisioned_owner_on_accept
from apps.workspaces.models import WorkspaceMembership
from apps.workspaces.serializers.workspace_serializers import WorkspaceMembershipSerializer

# Client hint: skip workspace/company provisioning onboarding (invite & join flows).
WORKSPACE_ONBOARDING_EXEMPT_METADATA_KEY = "workspace_onboarding_exempt"


def _seat_limit_response_if_full(workspace):
    """
    Pending invitations don't hold a seat, so the plan's seat limit is enforced
    here, when the invite is redeemed. Must run inside a transaction: the
    workspace row is locked so two invites can't claim the same last seat.
    """
    from apps.billing.entitlements import check_seats
    from apps.workspaces.models import Workspace

    Workspace.objects.select_for_update().filter(pk=workspace.pk).first()

    result = check_seats(workspace, delta=1)
    if result.allowed:
        return None
    return invite_seat_limit_response(limit=result.limit, used=result.used)


def _mark_workspace_onboarding_exempt(user: User) -> None:
    md = dict(user.metadata or {})
    if md.get(WORKSPACE_ONBOARDING_EXEMPT_METADATA_KEY):
        return
    md[WORKSPACE_ONBOARDING_EXEMPT_METADATA_KEY] = True
    user.metadata = md
    user.save(update_fields=["metadata"])


@api_view(['GET'])
@permission_classes([AllowAny])
def get_invite_details(request):
    """
    Get details about an invitation (for displaying to user before acceptance).
    
    Query params:
        token: The invitation token
    """
    token_raw = request.query_params.get('token')
    
    if not token_raw:
        return invite_token_required_response()

    token = parse_invite_token(token_raw)
    if token is None:
        return invite_not_found_response()
    
    try:
        invitation = WorkspaceMembership.objects.select_related(
            'workspace', 'invited_by'
        ).get(invite_token=token)

        if invitation.workspace.deletion_scheduled_at:
            return workspace_scheduled_for_deletion_response()

        # Get invited email
        invited_email = invitation.user.email if invitation.user else invitation.invited_email
        
        # Check if user exists (to determine if signup is needed)
        user_exists = User.objects.filter(email=invited_email).exists() if invited_email else False
        
        return Response({
            'token': str(invitation.invite_token),
            'workspace_name': invitation.workspace.name,
            'workspace_id': str(invitation.workspace.id),
            'role': invitation.role,
            'invited_email': invited_email,
            'invited_by_name': invitation.invited_by.name if invitation.invited_by else None,
            'user_exists': user_exists,
            'requires_signup': not user_exists,
        }, status=status.HTTP_200_OK)
        
    except WorkspaceMembership.DoesNotExist:
        return invite_not_found_response()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def accept_invite(request):
    """
    Accept a workspace invitation (for logged-in users).
    
    Body:
        token: The invitation token
    """
    token_raw = request.data.get('token')
    
    if not token_raw:
        return invite_token_required_response()

    token = parse_invite_token(token_raw)
    if token is None:
        return invite_already_used_response()
    
    try:
        with transaction.atomic():
            invitation = WorkspaceMembership.objects.select_related(
                'workspace'
            ).get(invite_token=token)

            if invitation.workspace.deletion_scheduled_at:
                return workspace_scheduled_for_deletion_response()
            
            # Get the email this invitation was for
            invited_email = invitation.user.email if invitation.user else invitation.invited_email
            
            # Verify the logged-in user matches the invitation email
            if invited_email and request.user.email.lower() != invited_email.lower():
                return invite_email_mismatch_response(invited_email=invited_email)
            
            # Check if user already has a membership (shouldn't happen but be safe)
            existing_membership = WorkspaceMembership.objects.filter(
                workspace=invitation.workspace,
                user=request.user,
                is_active=True
            ).exclude(id=invitation.id).first()
            
            if existing_membership:
                # Delete the invitation since user is already a member
                invitation.delete()
                return invite_already_member_response(
                    workspace_id=str(invitation.workspace_id),
                )

            seat_limit_response = _seat_limit_response_if_full(invitation.workspace)
            if seat_limit_response is not None:
                return seat_limit_response

            # Accept the invitation
            invitation.user = request.user
            invitation.invite_token = None
            invitation.invited_email = None
            invitation.is_active = True
            invitation.joined_at = timezone.now()
            invitation.save()

            apply_provisioned_owner_on_accept(invitation.workspace, request.user)

            _mark_workspace_onboarding_exempt(request.user)

            # Mark onboarding as completed for invited users (stay in invited workspace).
            from apps.onboarding.services.onboarding_service import OnboardingService

            OnboardingService.complete_onboarding(
                request.user,
                joined_workspace=invitation.workspace,
            )

            # Link business card if it exists for this email
            from apps.users.models import BusinessCard
            BusinessCard.objects.filter(
                invited_email=request.user.email,
                workspace=invitation.workspace,
                user__isnull=True
            ).update(user=request.user, invited_email=None)

            from apps.users.services.default_business_card import (
                ensure_default_business_card_for_new_member,
            )

            ensure_default_business_card_for_new_member(
                request.user, invitation.workspace
            )

            invitation.workspace.refresh_from_db()
            
            serializer = WorkspaceMembershipSerializer(invitation)
            return Response({
                'message': f'Successfully joined {invitation.workspace.name}',
                'membership': serializer.data,
                'workspace_id': str(invitation.workspace.id),
            }, status=status.HTTP_200_OK)
            
    except WorkspaceMembership.DoesNotExist:
        return invite_already_used_response()


@api_view(['POST'])
@permission_classes([AllowAny])
def signup_with_invite(request):
    """
    Sign up and accept invitation in one step.
    
    Body:
        token: The invitation token
        name: User's full name
        password: User's password
    """
    token_raw = request.data.get('token')
    
    if not token_raw:
        return invite_token_required_response()

    token = parse_invite_token(token_raw)
    if token is None:
        return invite_already_used_response()
    
    try:
        invitation = WorkspaceMembership.objects.select_related(
            'workspace'
        ).get(invite_token=token)

        if invitation.workspace.deletion_scheduled_at:
            return workspace_scheduled_for_deletion_response()
        
        # Get the invited email
        invited_email = invitation.user.email if invitation.user else invitation.invited_email
        
        if not invited_email:
            return Response(
                {
                    'error': 'No email associated with this invitation.',
                    'code': InviteErrorCode.NO_EMAIL,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        
        # Check if user already exists
        if User.objects.filter(email=invited_email).exists():
            return Response(
                {
                    'error': 'An account already exists for this email. Please sign in instead.',
                    'code': InviteErrorCode.USER_ALREADY_EXISTS,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        
        # Create signup data with the invited email (workspace name optional for profile metadata).
        signup_data = {
            'email': invited_email,
            'name': request.data.get('name', ''),
            'password': request.data.get('password', ''),
            'company_name': (request.data.get('company_name') or invitation.workspace.name or '').strip(),
        }

        serializer = SignupSerializer(
            data=signup_data,
            context={'require_company': False},
        )
        if serializer.is_valid():
            with transaction.atomic():
                seat_limit_response = _seat_limit_response_if_full(
                    invitation.workspace
                )
                if seat_limit_response is not None:
                    return seat_limit_response

                # Create the user
                user = serializer.save()
                send_welcome_email(user.email, user.name)
                log_auth_event(user, 'login', request, {'action': 'signup_with_invite'})
                
                # Accept the invitation
                invitation.user = user
                invitation.invite_token = None
                invitation.invited_email = None
                invitation.is_active = True
                invitation.joined_at = timezone.now()
                invitation.save()

                apply_provisioned_owner_on_accept(invitation.workspace, user)

                _mark_workspace_onboarding_exempt(user)

                # Mark onboarding as completed for invited users (stay in invited workspace).
                from apps.onboarding.services.onboarding_service import OnboardingService

                OnboardingService.complete_onboarding(
                    user,
                    joined_workspace=invitation.workspace,
                )

                # Link business card if it exists for this email
                from apps.users.models import BusinessCard
                BusinessCard.objects.filter(
                    invited_email=user.email,
                    workspace=invitation.workspace,
                    user__isnull=True
                ).update(user=user, invited_email=None)

                from apps.users.services.default_business_card import (
                    ensure_default_business_card_for_new_member,
                )

                ensure_default_business_card_for_new_member(user, invitation.workspace)

            user.refresh_from_db()
            
            # Generate tokens
            refresh = RefreshToken.for_user(user)
            
            return Response({
                'message': f'Account created and joined {invitation.workspace.name}',
                'user': UserSerializer(user).data,
                'access': str(refresh.access_token),
                'refresh': str(refresh),
                'workspace_id': str(invitation.workspace.id),
                'workspace_name': invitation.workspace.name,
            }, status=status.HTTP_201_CREATED)
        
        # Return validation errors
        error_message = 'Validation failed'
        if serializer.errors:
            first_error = next(iter(serializer.errors.values()))
            if isinstance(first_error, list) and first_error:
                error_message = first_error[0]
            else:
                error_message = str(first_error)
        
        return Response({
            'error': error_message,
            'errors': serializer.errors
        }, status=status.HTTP_400_BAD_REQUEST)
        
    except WorkspaceMembership.DoesNotExist:
        return invite_already_used_response()
