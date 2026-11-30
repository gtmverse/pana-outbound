from django.urls import path
from rest_framework.routers import DefaultRouter

from apps.developers.api.views import (
    DeveloperMetadataViewSet,
    WorkspaceAccessTokenViewSet,
    WorkspaceWebhookViewSet,
)

router = DefaultRouter()
router.register(
    r'access-tokens',
    WorkspaceAccessTokenViewSet,
    basename='developer-access-tokens',
)
router.register(
    r'webhooks',
    WorkspaceWebhookViewSet,
    basename='developer-webhooks',
)
router.register(
    r'',
    DeveloperMetadataViewSet,
    basename='developer-metadata',
)

urlpatterns = router.urls
