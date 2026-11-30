"""
Unversioned public API routes (stable share URLs).

These intentionally omit /v1/ or /v2/ so QR codes, business-card links, and
embedded forms keep working across API version bumps.
"""

from django.urls import path, include
from apps.events.api.hosting_public_urls import attendee_urlpatterns, staff_urlpatterns
from apps.events.api.ticketing_public_urls import order_urlpatterns, payment_webhook_urlpatterns
from apps.events.api.views import PublicEventCalendarIcsView, PublicEventRedirectView

urlpatterns = [
    path('events/', include('apps.events.api.public_urls')),
    path('business-cards/', include('apps.users.api.public_urls')),
    path('forms/', include('apps.forms.api.public_urls')),
    path('landing-pages/', include('apps.landing_pages.api.public_urls')),
    path('workspaces/', include('apps.workspaces.api.public_urls')),
    path('qr/', include('apps.qr.public_urls')),
    path('individual-qr/', include('apps.users.api.individual_qr_public_urls')),
    path('badges/', include('apps.leads.api.public_urls')),
    path('rsvp/', include('apps.events.api.public_rsvp_urls')),
    path('attendee/', include(attendee_urlpatterns)),
    path('staff/', include(staff_urlpatterns)),
    path('exhibitor/', include('apps.events.api.exhibitor_portal_urls')),
    path('orders/', include(order_urlpatterns)),
    path('payments/', include(payment_webhook_urlpatterns)),
    
    # Alias routes for WhatsApp dynamic buttons (requires dynamic variable at the end of URL)
    path('calendar-ics/<uuid:pk>', PublicEventCalendarIcsView.as_view(), name='public-calendar-ics-alias'),
    path('event-feedback/<uuid:pk>', PublicEventRedirectView.as_view(url_field_name='survey_url'), name='public-event-feedback-alias'),
    path('event-recordings/<uuid:pk>', PublicEventRedirectView.as_view(url_field_name='recording_url'), name='public-event-recordings-alias'),
]
