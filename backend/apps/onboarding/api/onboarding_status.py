from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status
from apps.onboarding.services import OnboardingService
from apps.onboarding.serializers import OnboardingSummarySerializer


@api_view(['GET', 'POST', 'PUT'])
@permission_classes([IsAuthenticated])
def get_onboarding_data(request):
    """
    Get or save complete onboarding data for user.
    GET /api/v1/onboarding/ - Returns all onboarding data in one response.
    POST /api/v1/onboarding/ - Saves all onboarding data in one request.
    PUT is accepted as an alias for POST (e.g. Postman / clients without trailing slash).
    """
    try:
        user = request.user

        workspace_id = None

        if request.method in ('POST', 'PUT'):
            # Save all onboarding data in one call
            data = request.data

            # Save company data
            if data.get('company'):
                company_data = {
                    'name': data['company'].get('name'),
                    'industry': data['company'].get('industry', ''),
                    'website': data['company'].get('website', ''),
                    'logo': data['company'].get('logo', ''),
                    'company_sizes': data['company'].get('company_sizes', []),
                }
                if company_data['name']:
                    OnboardingService.update_company_info(user, company_data)

            if data.get('icp'):
                icp_data = {
                    'target_roles': data['icp'].get('target_roles', []),
                    'target_company_sizes': data['icp'].get('target_company_sizes', []),
                }
                OnboardingService.update_icp(user, icp_data)

            if data.get('goals'):
                goals_data = {
                    'primary_goals': data['goals'].get('primary_goals', []),
                    'average_deal_size': data['goals'].get('average_deal_size', ''),
                    'event_budget': data['goals'].get('event_budget', ''),
                    'target_region': data['goals'].get('target_region', ''),
                }
                OnboardingService.update_goals(user, goals_data)

            # Save profile data
            if data.get('profile'):
                profile_data = {
                    'full_name': data['profile'].get('full_name'),
                    'role': data['profile'].get('role'),
                    'job_title': data['profile'].get('job_title'),
                    'bio': data['profile'].get('bio', ''),
                    'photo': data['profile'].get('photo', ''),
                }
                if profile_data['full_name'] and (
                    profile_data['role'] or profile_data['job_title']
                ):
                    OnboardingService.update_personal_profile(user, profile_data)

            if data.get('calendar'):
                calendar_data = {
                    'provider': data['calendar'].get('provider'),
                    'access_token': data['calendar'].get('access_token'),
                    'refresh_token': data['calendar'].get('refresh_token', ''),
                    'token_expiry': data['calendar'].get('token_expiry'),
                    'calendar_id': data['calendar'].get('calendar_id', ''),
                    'calendar_email': data['calendar'].get('calendar_email', ''),
                }
                if calendar_data['provider'] and calendar_data['access_token']:
                    OnboardingService.connect_calendar(user, calendar_data)

            if data.get('invitations'):
                invitations = data['invitations']
                if isinstance(invitations, list) and len(invitations) > 0:
                    OnboardingService.send_team_invitations(user, invitations)

            if data.get('complete', False):
                result = OnboardingService.complete_onboarding(user)
                workspace_id = result.get('workspace_id')

        summary_data = OnboardingService.get_onboarding_summary(user)

        if not summary_data:
            return Response(
                {'error': 'Onboarding session not found'},
                status=status.HTTP_404_NOT_FOUND,
            )

        serializer = OnboardingSummarySerializer(summary_data)
        return Response(
            {
                'success': True,
                'workspace_id': workspace_id,
                'data': serializer.data,
            },
            status=status.HTTP_200_OK,
        )

    except ValueError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def complete_onboarding(request):
    """
    Mark onboarding as completed for the user.
    POST /api/v1/onboarding/complete/
    """
    try:
        user = request.user

        result = OnboardingService.complete_onboarding(user)

        summary_data = OnboardingService.get_onboarding_summary(user)
        serializer = OnboardingSummarySerializer(summary_data)

        return Response(
            {
                'message': 'Onboarding completed successfully',
                'workspace_id': result['workspace_id'],
                'data': serializer.data,
            },
            status=status.HTTP_200_OK,
        )

    except Exception as e:
        return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
