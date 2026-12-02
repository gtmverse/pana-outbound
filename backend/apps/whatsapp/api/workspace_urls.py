from django.urls import path, include
from rest_framework.routers import DefaultRouter
from apps.whatsapp.api.views import WorkspaceWhatsAppCampaignViewSet, WorkspaceWhatsAppCampaignStepViewSet

router = DefaultRouter()
router.register(r'whatsapp-campaigns', WorkspaceWhatsAppCampaignViewSet, basename='whatsapp-campaign')

# Nested router for steps? Actually DRF routers don't easily do nested. Let's do simple paths.
# Wait, for steps we can use drf-nested-routers if installed, or just simple path.
# Let's use simple path or register with campaigns as prefix.

urlpatterns = [
    path('', include(router.urls)),
    path('whatsapp-campaigns/<uuid:campaign_pk>/steps/', WorkspaceWhatsAppCampaignStepViewSet.as_view({'get': 'list', 'post': 'create'}), name='whatsapp-campaign-steps'),
    path('whatsapp-campaigns/<uuid:campaign_pk>/steps/<uuid:pk>/', WorkspaceWhatsAppCampaignStepViewSet.as_view({'get': 'retrieve', 'put': 'update', 'patch': 'partial_update', 'delete': 'destroy'}), name='whatsapp-campaign-step-detail'),
    # The step viewset is wired by hand rather than a router, so @action routes
    # are not generated for it.
    path('whatsapp-campaigns/<uuid:campaign_pk>/steps/<uuid:pk>/reorder/', WorkspaceWhatsAppCampaignStepViewSet.as_view({'post': 'reorder'}), name='whatsapp-campaign-step-reorder'),
]
