# event-management/backend/apps/types/api/urls.py
from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import ( EventTypeViewSet, EventSubTypeViewSet)

router = DefaultRouter()
router.register(r'subtypes', EventSubTypeViewSet, basename='subtypes')
router.register(r'', EventTypeViewSet, basename='types')

urlpatterns = [
    path('', include(router.urls)),
]

