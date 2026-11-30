from django.urls import path
from rest_framework.routers import DefaultRouter

from apps.linkedin_campaigns.api.views import (
    LinkedInConnectionViewSet,
    LinkedInSequenceViewSet,
    unipile_webhook_listener,
)

router = DefaultRouter()
router.register(
    r'linkedin-connections',
    LinkedInConnectionViewSet,
    basename='linkedin-connections',
)
router.register(
    r'linkedin-sequences',
    LinkedInSequenceViewSet,
    basename='linkedin-sequences',
)

urlpatterns = router.urls + [
    path('webhooks/unipile/', unipile_webhook_listener, name='unipile-webhook'),
]


