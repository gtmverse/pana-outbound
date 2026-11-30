from django.urls import path

from . import views

urlpatterns = [
    path("", views.EventQRCodeListCreateView.as_view(), name="event-qrcode-list"),
    path("analytics/", views.EventQRAnalyticsView.as_view(), name="event-qrcode-analytics"),
    path("scans/", views.EventQRScanLogView.as_view(), name="event-qrcode-scan-log"),
    path("export-zip/", views.QRCodeBulkExportView.as_view(), name="event-qrcode-bulk-export"),
]
