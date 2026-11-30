from django.urls import path
from rest_framework.routers import DefaultRouter

from apps.email_campaigns.api.campaign_replies import CampaignRepliesViewSet
from apps.email_campaigns.api.views import (
    EmailCampaignViewSet,
    EmailSendLogViewSet,
    EmailSequenceViewSet,
    EmailUnsubscribeViewSet,
    MailboxConnectionViewSet,
    OutreachAutomationsViewSet,
)

router = DefaultRouter()
router.register(
    r'campaign-replies',
    CampaignRepliesViewSet,
    basename='campaign-replies',
)
router.register(
    r'mailbox-connections',
    MailboxConnectionViewSet,
    basename='mailbox-connections',
)
router.register(
    r'email-campaigns',
    EmailCampaignViewSet,
    basename='email-campaigns',
)
router.register(
    r'email-sequences',
    EmailSequenceViewSet,
    basename='email-sequences',
)
router.register(
    r'outreach-automations',
    OutreachAutomationsViewSet,
    basename='outreach-automations',
)
router.register(
    r'email-send-logs',
    EmailSendLogViewSet,
    basename='email-send-logs',
)
router.register(
    r'email-unsubscribes',
    EmailUnsubscribeViewSet,
    basename='email-unsubscribes',
)

urlpatterns = router.urls
