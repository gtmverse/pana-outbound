from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import CustomFieldViewSet

router = DefaultRouter()
router.register(r'', CustomFieldViewSet, basename='custom-field')

urlpatterns = [
    path('', include(router.urls)),
]
