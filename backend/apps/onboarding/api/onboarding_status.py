# event-management/backend/apps/onboarding/api/onboarding_status.py
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status
from apps.onboarding.services import OnboardingService
from apps.onboarding.serializers import OnboardingSummarySerializer
from apps.billing.services.subscription_access import individual_requires_subscription
from apps.users.services.plan_segment import (
    PLAN_SEGMENT_TEAM,
    get_plan_segment_from_metadata,
)
from apps.workspaces.models import WorkspaceMembership


def _active_workspace_for_user(user):
    membership = (
        WorkspaceMembership.objects.filter(user=user, is_active=True)
        .select_related('workspace')
        .order_by('-created_at')
        .first()
    )
    return membership.workspace if membership else None


def _individual_blocked_from_complete(user) -> str | None:
    """Return error message if individual must subscribe before completing."""
    if bool((user.metadata or {}).get('workspace_onboarding_exempt')):
        return None
    segment = get_plan_segment_from_metadata(user.metadata)
    if segment == PLAN_SEGMENT_TEAM:
        return None
    # Free plan: individuals finish onboarding without paying.
    from django.conf import settings

    if getattr(settings, 'OLAI_FREE_PLAN_ENABLED', False):
        return None
    workspace = _active_workspace_for_user(user)
    if workspace is not None:
        if individual_requires_subscription(workspace):
            return (
                'Individual plans require an active subscription '
                'before finishing onboarding.'
            )
        return None
    # Individual (or unset) with no workspace — still require pay before complete.
    return (
        'Individual plans require an active subscription '
        'before finishing onboarding.'
    )


def _record_onboarding_started(user) -> None:
    from apps.olai_lifecycle.models import ProductSignal
    from apps.olai_lifecycle.services.eligibility import is_olai_segment, onboarding_completed
    from apps.olai_lifecycle.services.signals import record_signal

    if is_olai_segment(user) and not onboarding_completed(user):
        record_signal(user, ProductSignal.ONBOARDING_STARTED, source='web')


def _olai_resume_step(user) -> str:
    """Where an Olai user left off ('onboarding' | 'payment'), so the generic
    reminder-email link resumes at the right stage on any device."""
    from apps.olai_lifecycle.services.eligibility import is_olai_segment, resume_step_for

    if not is_olai_segment(user):
        return ''
    try:
        return resume_step_for(user)
    except Exception:
        return ''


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
        _record_onboarding_started(user)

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

            # Save business card data (optional)
            if data.get('business_card'):
                business_card_data = {
                    'full_name': data['business_card'].get('full_name', ''),
                    'designation': data['business_card'].get('designation', ''),
                    'company_name': data['business_card'].get('company_name', ''),
                    'phone_country_code': data['business_card'].get(
                        'phone_country_code', '+1'
                    ),
                    'phone_number': data['business_card'].get('phone_number', ''),
                    'work_email': data['business_card'].get('work_email', ''),
                    'social_links': data['business_card'].get('social_links', []),
                    'website': data['business_card'].get('website', '') or '',
                    'location': data['business_card'].get('location', '') or '',
                    'bio': data['business_card'].get('bio', '') or '',
                    'layout_id': data['business_card'].get('layout_id', '') or '',
                    'colors': data['business_card'].get('colors') or {},
                    'card_avatar_url': data['business_card'].get('card_avatar_url', '')
                    or '',
                    'company_logo': data['business_card'].get('company_logo', '') or '',
                    'banner_image_url': data['business_card'].get('banner_image_url', '') or '',
                }
                if business_card_data['full_name'] and business_card_data['work_email']:
                    try:
                        OnboardingService.create_business_card(user, business_card_data)
                    except Exception:
                        import logging

                        logging.getLogger(__name__).exception(
                            "Failed to save business card during onboarding for %s",
                            user.email,
                        )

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
                block_msg = _individual_blocked_from_complete(user)
                if block_msg:
                    return Response(
                        {'error': block_msg},
                        status=status.HTTP_402_PAYMENT_REQUIRED,
                    )
                result = OnboardingService.complete_onboarding(user)
                workspace_id = result.get('workspace_id')

        summary_data = OnboardingService.get_onboarding_summary(user)

        if not summary_data:
            return Response(
                {'error': 'Onboarding session not found'},
                status=status.HTTP_404_NOT_FOUND,
            )

        serializer = OnboardingSummarySerializer(summary_data)
        workspace = _active_workspace_for_user(user)
        return Response(
            {
                'success': True,
                'workspace_id': workspace_id,
                'data': serializer.data,
                'individual_requires_subscription': (
                    individual_requires_subscription(workspace)
                    if workspace
                    else False
                ),
                'olai_resume_step': _olai_resume_step(user),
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
        block_msg = _individual_blocked_from_complete(user)
        if block_msg:
            return Response(
                {'error': block_msg},
                status=status.HTTP_402_PAYMENT_REQUIRED,
            )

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
