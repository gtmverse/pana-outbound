from django.urls import path

from . import views

urlpatterns = [
    path("", views.EventSocialCardListCreateView.as_view(), name="event-social-card-list"),
    path("generate/", views.EventSocialCardGenerateView.as_view(), name="event-social-card-generate"),
    path("<uuid:pk>/", views.EventSocialCardDetailView.as_view(), name="event-social-card-detail"),
    path("<uuid:pk>/status/", views.EventSocialCardStatusView.as_view(), name="event-social-card-status"),
    path("<uuid:pk>/refine/", views.EventSocialCardRefineView.as_view(), name="event-social-card-refine"),
]
