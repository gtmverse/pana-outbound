from django.urls import path

from apps.notifications.api.device_views import device_registration

urlpatterns = [
    path('', device_registration, name='device-registration'),
]
