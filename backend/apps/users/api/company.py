# event-management/backend/apps/users/api/company.py
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from apps.onboarding.models import OnboardingSession


@api_view(['PATCH'])
@permission_classes([IsAuthenticated])
def update_company_view(request):
    """
    Update company information in onboarding session.
    PATCH /api/v1/users/company/
    """
    try:
        user = request.user
        
        # Get or create onboarding session
        session, created = OnboardingSession.objects.get_or_create(user=user)
        
        # Update company fields
        if 'company_name' in request.data:
            session.company_name = request.data['company_name']
        if 'company_industry' in request.data:
            session.company_industry = request.data['company_industry']
        if 'company_size' in request.data:
            session.company_description = request.data['company_size']
        if 'company_website' in request.data:
            session.company_website = request.data['company_website']
        
        session.save()
        
        return Response({
            'message': 'Company information updated successfully',
            'company': {
                'name': session.company_name,
                'industry': session.company_industry,
                'company_size': session.company_description,
                'website': session.company_website,
            }
        }, status=status.HTTP_200_OK)
    
    except Exception as e:
        return Response(
            {'error': str(e)},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )
