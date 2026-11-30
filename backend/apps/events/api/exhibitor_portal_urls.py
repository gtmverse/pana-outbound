from django.urls import path

from .exhibitor_portal_views import (
    BoothLeadDetailView,
    BoothLeadExportView,
    BoothLeadScanView,
    BoothLeadsView,
    BoothTeamMemberView,
    BoothTeamView,
    BoothView,
    ExhibitorForgotPasswordView,
    ExhibitorInviteView,
    ExhibitorLoginView,
    ExhibitorLogoutView,
    ExhibitorMeView,
    ExhibitorResetPasswordView,
)

urlpatterns = [
    path('auth/login/', ExhibitorLoginView.as_view(), name='exhibitor-login'),
    path('auth/logout/', ExhibitorLogoutView.as_view(), name='exhibitor-logout'),
    path('auth/me/', ExhibitorMeView.as_view(), name='exhibitor-me'),
    path('auth/forgot-password/', ExhibitorForgotPasswordView.as_view(), name='exhibitor-forgot-password'),
    path('auth/reset-password/', ExhibitorResetPasswordView.as_view(), name='exhibitor-reset-password'),
    path('invites/<str:token>/', ExhibitorInviteView.as_view(), name='exhibitor-invite'),
    path('booths/<str:code>/', BoothView.as_view(), name='exhibitor-booth'),
    path('booths/<str:code>/leads/', BoothLeadsView.as_view(), name='exhibitor-booth-leads'),
    path('booths/<str:code>/leads/scan/', BoothLeadScanView.as_view(), name='exhibitor-booth-leads-scan'),
    path('booths/<str:code>/leads/export/', BoothLeadExportView.as_view(), name='exhibitor-booth-leads-export'),
    path('booths/<str:code>/leads/<uuid:lead_id>/', BoothLeadDetailView.as_view(), name='exhibitor-booth-lead'),
    path('booths/<str:code>/team/', BoothTeamView.as_view(), name='exhibitor-booth-team'),
    path('booths/<str:code>/team/<uuid:member_id>/', BoothTeamMemberView.as_view(), name='exhibitor-booth-team-member'),
]
