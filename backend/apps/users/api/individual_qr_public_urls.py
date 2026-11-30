from django.urls import path

from apps.users.api.individual_qr import (
    public_individual_qr_link,
    public_individual_qr_scan,
    public_individual_qr_unlock,
)

urlpatterns = [
    path("<slug:slug>/unlock/", public_individual_qr_unlock, name="public-individual-qr-unlock"),
    path("<slug:slug>/scan/", public_individual_qr_scan, name="public-individual-qr-scan"),
    path("<slug:slug>/", public_individual_qr_link, name="public-individual-qr"),
]
