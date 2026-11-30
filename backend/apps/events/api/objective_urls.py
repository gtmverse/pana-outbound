from django.urls import path

from .objective_views import (
    EventKeyResultDetailView,
    EventKeyResultListCreateView,
    EventObjectiveDetailView,
    EventObjectiveListCreateView,
)

urlpatterns = [
    path("", EventObjectiveListCreateView.as_view(), name="event-objectives-list"),
    path(
        "<uuid:objective_id>/",
        EventObjectiveDetailView.as_view(),
        name="event-objectives-detail",
    ),
    path(
        "<uuid:objective_id>/key-results/",
        EventKeyResultListCreateView.as_view(),
        name="event-key-results-list",
    ),
    path(
        "<uuid:objective_id>/key-results/<uuid:key_result_id>/",
        EventKeyResultDetailView.as_view(),
        name="event-key-results-detail",
    ),
]
