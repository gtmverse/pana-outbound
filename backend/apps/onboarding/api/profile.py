# event-management/backend/apps/onboarding/api/profile.py
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from apps.onboarding.serializers import OnboardingSessionSerializer
from apps.onboarding.services import OnboardingService


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def update_profile(request):
    """
    Update personal profile.
    POST /api/v1/onboarding/profile/
    """
    try:
        user = request.user
        
        profile_data = {
            'full_name': request.data.get('full_name'),
            'role': request.data.get('role'),
            'job_title': request.data.get('job_title'),
            'bio': request.data.get('bio', ''),
            'photo': request.data.get('photo', ''),
        }
        
        if not profile_data['full_name']:
            return Response(
                {'error': 'Full name is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        if not profile_data.get('role') and not profile_data.get('job_title'):
            return Response(
                {'error': 'Role is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        session = OnboardingService.update_personal_profile(user, profile_data)
        serializer = OnboardingSessionSerializer(session)
        
        return Response(serializer.data, status=status.HTTP_200_OK)
    
    except ValueError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
