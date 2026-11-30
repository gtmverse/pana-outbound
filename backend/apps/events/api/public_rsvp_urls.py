from django.urls import path
from .rsvp_views import PublicRSVPDetailsView

urlpatterns = [
    path('<str:token>/', PublicRSVPDetailsView.as_view(), name='public-rsvp-details'),
]
