from django.urls import path
from .views import PublicEventDetailView, PublicEventCalendarIcsView
from .ticketing_public_views import (
    PublicBoothOrderCreateView,
    PublicBoothQuoteView,
    PublicBoothsView,
    PublicOrderCreateView,
    PublicQuoteView,
    PublicTicketsView,
)

urlpatterns = [
    path('<uuid:pk>/', PublicEventDetailView.as_view(), name='public-event-detail'),
    path('<uuid:pk>/calendar.ics', PublicEventCalendarIcsView.as_view(), name='public-event-calendar'),
    path('<uuid:event_id>/tickets/', PublicTicketsView.as_view(), name='public-event-tickets'),
    path('<uuid:event_id>/tickets/quote/', PublicQuoteView.as_view(), name='public-event-tickets-quote'),
    path('<uuid:event_id>/orders/', PublicOrderCreateView.as_view(), name='public-event-orders'),
    path('<uuid:event_id>/booths/', PublicBoothsView.as_view(), name='public-event-booths'),
    path('<uuid:event_id>/booths/quote/', PublicBoothQuoteView.as_view(), name='public-event-booths-quote'),
    path('<uuid:event_id>/booth-orders/', PublicBoothOrderCreateView.as_view(), name='public-event-booth-orders'),
]
