from django.urls import path

from .activation_views import (
    EventActivationEnsureDefaultsView,
    TouchpointTypeDetailView,
    TouchpointTypeListCreateView,
)

urlpatterns = [
    path(
        "",
        TouchpointTypeListCreateView.as_view(),
        name="touchpoint-type-list-create",
    ),
    path(
        "ensure-defaults/",
        EventActivationEnsureDefaultsView.as_view(),
        name="touchpoint-type-ensure-defaults",
    ),
    path(
        "<uuid:pk>/",
        TouchpointTypeDetailView.as_view(),
        name="touchpoint-type-detail",
    ),
]
