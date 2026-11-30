# event-management/backend/apps/onboarding.urls.py
from django.urls import path
from apps.onboarding.api import (
    update_company,
    update_profile,
    connect_calendar,
    send_invitations,
    accept_invitation,
    get_onboarding_data,
    complete_onboarding,
    suggest_company_from_email,
)
from apps.onboarding.api.options import get_options

app_name = 'onboarding'

urlpatterns = [
    # Options for onboarding/profile dropdowns (industries, company_sizes, roles). Public for mobile.
    path('options/', get_options, name='get_options'),
    path(
        'suggest-company/',
        suggest_company_from_email,
        name='suggest_company_from_email',
    ),
    # Main endpoint - get all onboarding data in single call
    path('', get_onboarding_data, name='get_onboarding_data'),
    
    # Individual step updates (all return complete onboarding data)
    path('company/', update_company, name='update_company'),
    path('profile/', update_profile, name='update_profile'),
    path('calendar/', connect_calendar, name='connect_calendar'),
    path('invitations/', send_invitations, name='send_invitations'),
    path('invitations/accept/', accept_invitation, name='accept_invitation'),
    
    # Complete onboarding
    path('complete/', complete_onboarding, name='complete_onboarding'),
]
