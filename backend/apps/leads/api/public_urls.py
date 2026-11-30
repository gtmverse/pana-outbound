from django.urls import path

from .public_views import PublicBadgeQrView, PublicBadgeView

urlpatterns = [
    path(
        "<str:event_id>/<str:slug>/qr/",
        PublicBadgeQrView.as_view(),
        name="public-badge-qr",
    ),
    path(
        "<str:event_id>/<str:slug>/",
        PublicBadgeView.as_view(),
        name="public-badge",
    ),
]
