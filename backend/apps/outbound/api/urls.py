from django.urls import path

from apps.outbound.api import views

urlpatterns = [
    path("company-profile/", views.CompanyProfileView.as_view(), name="outbound-company-profile"),
    path("company-profile/analyze/", views.CompanyProfileAnalyzeView.as_view(), name="outbound-company-analyze"),
    path("icps/", views.ICPListCreateView.as_view(), name="outbound-icps"),
    path("icps/from-text/", views.ICPFromTextView.as_view(), name="outbound-icp-from-text"),
    path("icps/<uuid:icp_id>/", views.ICPDetailView.as_view(), name="outbound-icp-detail"),
    path("icps/<uuid:icp_id>/preview/", views.ICPPreviewView.as_view(), name="outbound-icp-preview"),
    path("campaigns/", views.CampaignListView.as_view(), name="outbound-campaigns"),
    path("campaigns/auto-create/", views.CampaignAutoCreateView.as_view(), name="outbound-campaign-auto-create"),
    path("campaigns/<uuid:campaign_id>/", views.CampaignDetailView.as_view(), name="outbound-campaign-detail"),
    path("campaigns/<uuid:campaign_id>/estimate/", views.CampaignEstimateView.as_view(), name="outbound-campaign-estimate"),
    path("campaigns/<uuid:campaign_id>/leads/", views.CampaignLeadsView.as_view(), name="outbound-campaign-leads"),
    path(
        "campaigns/<uuid:campaign_id>/<str:action>/",
        views.CampaignActionView.as_view(),
        name="outbound-campaign-action",
    ),
    path("accounts/", views.AccountListView.as_view(), name="outbound-accounts"),
    path("accounts/<uuid:account_id>/", views.AccountDetailView.as_view(), name="outbound-account-detail"),
]
