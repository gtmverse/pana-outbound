from django.urls import path

from .public_views import PublicLandingPageDetailView

urlpatterns = [
    path(
        "<uuid:pk>/",
        PublicLandingPageDetailView.as_view(),
        name="public-landing-page-detail",
    ),
]
