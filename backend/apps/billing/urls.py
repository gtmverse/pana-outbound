from django.urls import path

from apps.billing.api.views import revenuecat_webhook_view, stripe_webhook_view

urlpatterns = [
    path('stripe/webhook/', stripe_webhook_view, name='stripe_webhook'),
    path(
        'webhooks/revenuecat/',
        revenuecat_webhook_view,
        name='revenuecat_webhook',
    ),
]
