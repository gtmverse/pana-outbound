from django.urls import path

from .views import (
    BuiltinLandingTemplatesView,
    LandingAiChatView,
    LandingAiStatusView,
    LandingGenerateFromPromptView,
    LandingPageDetailView,
    LandingPageListCreateView,
    LandingRefineFromPromptView,
)

urlpatterns = [
    path("", LandingPageListCreateView.as_view(), name="landing-page-list-create"),
    path("ai-status/", LandingAiStatusView.as_view(), name="landing-page-ai-status"),
    path(
        "builtin-templates/",
        BuiltinLandingTemplatesView.as_view(),
        name="landing-page-builtin-templates",
    ),
    path(
        "generate-from-prompt/",
        LandingGenerateFromPromptView.as_view(),
        name="landing-page-generate-from-prompt",
    ),
    path("<uuid:pk>/", LandingPageDetailView.as_view(), name="landing-page-detail"),
    path(
        "<uuid:pk>/refine-from-prompt/",
        LandingRefineFromPromptView.as_view(),
        name="landing-page-refine-from-prompt",
    ),
    path(
        "<uuid:pk>/ai-chat/",
        LandingAiChatView.as_view(),
        name="landing-page-ai-chat",
    ),
]
