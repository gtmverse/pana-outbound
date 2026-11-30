from django.urls import path

from .ticketing_public_views import (
    PublicOrderRazorpayVerifyView,
    PublicOrderReceiptView,
    PublicOrderTestPayView,
    PublicOrderView,
    RazorpayTicketsWebhookView,
    StripeTicketsWebhookView,
)

order_urlpatterns = [
    path('<str:number>/', PublicOrderView.as_view(), name='public-order'),
    path('<str:number>/test-pay/', PublicOrderTestPayView.as_view(), name='public-order-test-pay'),
    path('<str:number>/razorpay/', PublicOrderRazorpayVerifyView.as_view(), name='public-order-razorpay'),
    path('<str:number>/receipt/', PublicOrderReceiptView.as_view(), name='public-order-receipt'),
]

payment_webhook_urlpatterns = [
    path('stripe/webhook/', StripeTicketsWebhookView.as_view(), name='tickets-stripe-webhook'),
    path('razorpay/webhook/', RazorpayTicketsWebhookView.as_view(), name='tickets-razorpay-webhook'),
]
