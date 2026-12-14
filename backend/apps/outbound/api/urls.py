from django.urls import path

from apps.outbound.api import reply_views, views

urlpatterns = [
    path("autostart/", views.AutostartView.as_view(), name="outbound-autostart"),
    path("agent/command/", views.AgentCommandView.as_view(), name="outbound-agent-command"),
    path("overview/", views.OverviewView.as_view(), name="outbound-overview"),
    path("insights/", views.InsightsView.as_view(), name="outbound-insights"),
    path("activity/", views.ActivityView.as_view(), name="outbound-activity"),
    path("replies/", reply_views.ReplyListView.as_view(), name="outbound-replies"),
    path("replies/<uuid:triage_id>/<str:action>/", reply_views.ReplyActionView.as_view(), name="outbound-reply-action"),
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
    path("prospects/locked/", views.LockedProspectsView.as_view(), name="outbound-prospects-locked"),
    path("prospects/<uuid:lead_id>/emails/", views.ProspectEmailsView.as_view(), name="outbound-prospect-emails"),
    path("agents/live/", views.AgentsLiveView.as_view(), name="outbound-agents-live"),
    path("agents/pause/", views.AgentsPauseView.as_view(), name="outbound-agents-pause"),
]
