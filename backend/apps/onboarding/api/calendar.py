from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from apps.onboarding.serializers import OnboardingSessionSerializer
from apps.onboarding.services import OnboardingService


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def connect_calendar(request):
    """
    Connect user's calendar (Google/Outlook).
    POST /api/v1/onboarding/calendar/
    """
    try:
        user = request.user
        
        calendar_data = {
            'provider': request.data.get('provider'),
            'access_token': request.data.get('access_token'),
            'refresh_token': request.data.get('refresh_token', ''),
            'token_expiry': request.data.get('token_expiry'),
            'calendar_id': request.data.get('calendar_id', ''),
            'calendar_email': request.data.get('calendar_email', ''),
        }
        
        if not calendar_data['provider'] or not calendar_data['access_token']:
            return Response(
                {'error': 'Provider and access_token are required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        if calendar_data['provider'] not in ['google', 'outlook']:
            return Response(
                {'error': 'Provider must be "google" or "outlook"'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        session = OnboardingService.connect_calendar(user, calendar_data)
        serializer = OnboardingSessionSerializer(session)
        
        return Response(serializer.data, status=status.HTTP_200_OK)
    
    except ValueError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
