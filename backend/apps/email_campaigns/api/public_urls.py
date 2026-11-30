from django.urls import path

from apps.email_campaigns.api.mailbox_webhooks import (
    gmail_pubsub_webhook,
    outlook_graph_webhook,
)
from apps.email_campaigns.api.views import (
    tracking_click_view,
    tracking_open_view,
    unsubscribe_view,
)

urlpatterns = [
    path(
        'unsubscribe/<uuid:workspace_id>/<str:token>/',
        unsubscribe_view,
        name='email-unsubscribe-public',
    ),
    path(
        'email-tracking/open/<str:tracking_token>/',
        tracking_open_view,
        name='email-tracking-open-public',
    ),
    path(
        'email-tracking/click/<str:tracking_token>/',
        tracking_click_view,
        name='email-tracking-click-public',
    ),
    path(
        'webhooks/mailbox/gmail/',
        gmail_pubsub_webhook,
        name='mailbox-gmail-pubsub-webhook',
    ),
    path(
        'webhooks/mailbox/outlook/',
        outlook_graph_webhook,
        name='mailbox-outlook-graph-webhook',
    ),
]
