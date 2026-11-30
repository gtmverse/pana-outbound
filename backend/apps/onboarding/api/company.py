# event-management/backend/apps/onboarding/api/company.py
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from apps.onboarding.serializers import OnboardingSessionSerializer
from apps.onboarding.services import OnboardingService


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def update_company(request):
    """
    Update company information.
    POST /api/v1/onboarding/company/
    """
    try:
        user = request.user
        company_data = {
            'name': request.data.get('name'),
            'industry': request.data.get('industry', ''),
            'website': request.data.get('website', ''),
            'logo': request.data.get('logo', ''),
            # 'description': request.data.get('description', ''),
            'company_sizes': request.data.get('company_sizes', []),
            'target_region': request.data.get('target_region', ''),
        }
        
        if not company_data['name']:
            return Response(
                {'error': 'Company name is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        session = OnboardingService.update_company_info(user, company_data)
        serializer = OnboardingSessionSerializer(session)
        
        return Response(serializer.data, status=status.HTTP_200_OK)
    
    except ValueError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
