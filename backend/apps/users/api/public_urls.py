from django.urls import path
from .public_views import (
    PublicBusinessCardDetailView,
    RecordBusinessCardScanView,
    RecordBusinessCardViewEventView,
    RecordBusinessCardContactDownloadView,
    RecordBusinessCardLinkTapView,
    public_business_card_lead_view,
    public_business_card_lead_capture_view,
    public_business_card_media_view,
)

urlpatterns = [
    path(
        "<str:identifier>/media/<str:asset>/",
        public_business_card_media_view,
        name="public-business-card-media",
    ),
    path("<str:identifier>/", PublicBusinessCardDetailView.as_view(), name="public-business-card-detail"),
    path("<str:identifier>/scan/", RecordBusinessCardScanView.as_view(), name="public-business-card-scan"),
    path(
        "<str:identifier>/view/",
        RecordBusinessCardViewEventView.as_view(),
        name="public-business-card-view-event",
    ),
    path(
        "<str:identifier>/contact-download/",
        RecordBusinessCardContactDownloadView.as_view(),
        name="public-business-card-contact-download",
    ),
    path(
        "<str:identifier>/link-tap/",
        RecordBusinessCardLinkTapView.as_view(),
        name="public-business-card-link-tap",
    ),
    path(
        "<str:identifier>/lead-capture/",
        public_business_card_lead_capture_view,
        name="public-business-card-lead-capture",
    ),
    path("<str:identifier>/leads/", public_business_card_lead_view, name="public-business-card-lead"),
]
