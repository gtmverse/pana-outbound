from django.urls import path

from . import views

urlpatterns = [
    path("<str:slug>/", views.QRPublicMetaView.as_view(), name="public-qrcode-meta"),
    path(
        "<str:slug>/scan/",
        views.QRPublicScanView.as_view(),
        name="public-qrcode-scan",
    ),
    path(
        "<str:slug>/gate/",
        views.QRPublicGateView.as_view(),
        name="public-qrcode-gate",
    ),
]
