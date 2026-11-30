"""
Version 1 API routes (canonical).

Mounted at /api/v1/ in project/urls.py.
When adding v2, copy patterns to project/api/v2/urls.py and wire breaking changes only there.
"""

from django.urls import path, include
from apps.onboarding.api.onboarding_status import get_onboarding_data
from apps.leads.api.demo_booking_note_views import (
    DemoBookingNoteDetailView,
    DemoBookingNoteListCreateView,
)
from apps.leads.api.lead_source_views import LeadSourceListView

urlpatterns = [
    # Global endpoints (no workspace context)
    path('users/', include('apps.users.urls')),
    path('workspaces/', include('apps.workspaces.urls')),
    path('billing/', include('apps.billing.urls')),
    path('platform/', include('apps.platform.api.urls')),
    path('integrations/', include('apps.integrations.urls')),
    # Accept POST/PUT without trailing slash (APPEND_SLASH cannot redirect those safely)
    path('onboarding', get_onboarding_data, name='onboarding_root_no_slash'),
    path('onboarding/', include('apps.onboarding.urls')),
    path('olai-lifecycle/', include('apps.olai_lifecycle.urls')),
    path('demo-bookings/', include('apps.leads.api.demo_bookings_urls')),
    path('leads/sources/', LeadSourceListView.as_view(), name='global-lead-sources-list'),
    path('leads/sources', LeadSourceListView.as_view(), name='global-lead-sources-list-no-slash'),
    path('lead-sources/', LeadSourceListView.as_view(), name='global-lead-sources'),
    path('lead-sources', LeadSourceListView.as_view(), name='global-lead-sources-no-slash'),
    path('', include('apps.email_campaigns.api.public_urls')),
    path('linkedin-campaigns/webhooks/unipile/', include([
        path('', __import__('apps.linkedin_campaigns.api.views', fromlist=['unipile_webhook_listener']).unipile_webhook_listener, name='unipile-webhook-global'),
    ])),

    # Workspace-scoped endpoints (require workspace_id)
    path('<uuid:workspace_id>/events/', include('apps.events.api.urls')),
    path('<uuid:workspace_id>/signals/', include('apps.pre_event_signals.api.urls')),
    path(
        '<uuid:workspace_id>/events/<uuid:event_id>/tasks/',
        include('apps.tasks.api.urls'),
    ),
    path(
        '<uuid:workspace_id>/events/<uuid:event_id>/qrcodes/',
        include('apps.qr.event_urls'),
    ),
    path(
        '<uuid:workspace_id>/events/<uuid:event_id>/social-cards/',
        include('apps.social_cards.event_urls'),
    ),
    path(
        '<uuid:workspace_id>/conversations/',
        include('apps.conversations.api.urls'),
    ),
    path(
        '<uuid:workspace_id>/voice-notes/',
        include('apps.conversations.api.voice_note_urls'),
    ),
    path('<uuid:workspace_id>/social-cards/', include('apps.social_cards.urls')),
    path('<uuid:workspace_id>/qrcodes/', include('apps.qr.urls')),
    path('<uuid:workspace_id>/leads/', include('apps.leads.urls')),
    path(
        '<uuid:workspace_id>/demo-bookings/<uuid:booking_id>/notes/',
        DemoBookingNoteListCreateView.as_view(),
        name='demo-booking-notes',
    ),
    path(
        '<uuid:workspace_id>/demo-bookings/<uuid:booking_id>/notes/<uuid:note_id>/',
        DemoBookingNoteDetailView.as_view(),
        name='demo-booking-note-detail',
    ),
    path('<uuid:workspace_id>/attachments/', include('apps.attachments.urls')),
    path('<uuid:workspace_id>/tags/', include('apps.tags.api.urls')),
    path(
        '<uuid:workspace_id>/lead-statuses/',
        include('apps.leads.api.lead_status_urls'),
    ),
    path(
        '<uuid:workspace_id>/lead-sources/',
        LeadSourceListView.as_view(),
        name='workspace-lead-sources',
    ),
    path(
        '<uuid:workspace_id>/lead-sources',
        LeadSourceListView.as_view(),
        name='workspace-lead-sources-no-slash',
    ),
    path('<uuid:workspace_id>/categories/', include('apps.categories.api.urls')),
    path(
        '<uuid:workspace_id>/event-objectives/',
        include('apps.events.api.objective_urls'),
    ),
    path(
        '<uuid:workspace_id>/touchpoint-types/',
        include('apps.events.api.touchpoint_urls'),
    ),
    path('<uuid:workspace_id>/types/', include('apps.types.api.urls')),
    path('<uuid:workspace_id>/teams/', include('apps.teams.api.urls')),
    path('<uuid:workspace_id>/roles/', include('apps.roles.api.urls')),
    path('<uuid:workspace_id>/custom-fields/', include('apps.custom_fields.urls')),
    path('<uuid:workspace_id>/email-templates/', include('apps.emails.api.urls')),
    path('<uuid:workspace_id>/expenses/', include('apps.expenses.api.urls')),
    path('<uuid:workspace_id>/forms/', include('apps.forms.api.urls')),
    path(
        '<uuid:workspace_id>/landing-pages/',
        include('apps.landing_pages.api.urls'),
    ),
    path('<uuid:workspace_id>/dashboard/', include('apps.dashboard.api.urls')),
    path('devices/', include('apps.notifications.api.device_urls')),
    path('<uuid:workspace_id>/notifications/', include('apps.notifications.api.urls')),
    path('<uuid:workspace_id>/developers/', include('apps.developers.api.urls')),
    path('<uuid:workspace_id>/credits/', include('apps.billing.api.credits_urls')),
    path(
        '<uuid:workspace_id>/integrations/',
        include('apps.integrations.api.platform.urls'),
    ),
    path(
        '<uuid:workspace_id>/',
        include('apps.email_campaigns.api.urls'),
    ),
    path(
        '<uuid:workspace_id>/',
        include('apps.linkedin_campaigns.api.urls'),
    ),
    path(
        '<uuid:workspace_id>/',
        include('apps.whatsapp.api.workspace_urls'),
    ),
]
