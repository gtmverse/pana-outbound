from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from apps.onboarding.serializers import OnboardingSessionSerializer
from apps.onboarding.services import OnboardingService


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def send_invitations(request):
    """
    Send invitations to team members.
    POST /api/v1/onboarding/invitations/
    """
    try:
        user = request.user
        
        invitations = request.data.get('invitations', [])
        
        if not invitations or not isinstance(invitations, list):
            return Response(
                {'error': 'Invitations list is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        session = OnboardingService.send_team_invitations(user, invitations)
        serializer = OnboardingSessionSerializer(session)
        
        return Response(serializer.data, status=status.HTTP_200_OK)
    
    except ValueError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def accept_invitation(request):
    """
    Accept a team invitation using token.
    POST /api/v1/onboarding/invitations/accept/
    """
    try:
        user = request.user
        token = request.data.get('token')
        
        if not token:
            return Response(
                {'error': 'Token is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        result = OnboardingService.accept_team_invitation(token, user)
        
        return Response(result, status=status.HTTP_200_OK)
    
    except ValueError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
