from django.urls import path, include
from rest_framework.routers import DefaultRouter

from .lead_status_views import LeadStatusViewSet

router = DefaultRouter()
router.register(r"", LeadStatusViewSet, basename="lead-status")

urlpatterns = [
    path("", include(router.urls)),
]
