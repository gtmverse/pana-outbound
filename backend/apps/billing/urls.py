from django.urls import path

from apps.billing.api.views import stripe_webhook_view

urlpatterns = [
    path('stripe/webhook/', stripe_webhook_view, name='stripe_webhook'),
]
