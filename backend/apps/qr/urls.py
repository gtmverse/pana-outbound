from django.urls import path

from . import views

urlpatterns = [
    path("<uuid:pk>/", views.QRCodeDetailView.as_view(), name="qrcode-detail"),
    path("<uuid:pk>/export/", views.QRCodeExportView.as_view(), name="qrcode-export"),
    path("<uuid:pk>/scans/", views.QRCodeScansView.as_view(), name="qrcode-scans"),
    path("<uuid:pk>/activity/", views.QRCodeActivityLogView.as_view(), name="qrcode-activity"),
    path("<uuid:pk>/revert/", views.QRCodeRevertView.as_view(), name="qrcode-revert"),
    path("scans/lookup/", views.QRScanLookupView.as_view(), name="qrcode-scan-lookup"),
    path("checkin/", views.QRCheckinView.as_view(), name="qrcode-checkin"),
]
