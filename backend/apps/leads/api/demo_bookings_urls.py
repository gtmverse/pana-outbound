from django.urls import path
from . import demo_bookings

urlpatterns = [
    path('', demo_bookings.list_demo_bookings, name='demo-bookings-list'),
    path('create/', demo_bookings.create_demo_booking, name='demo-booking-create'),
    path(
        'check-overlap/',
        demo_bookings.check_demo_booking_overlap,
        name='demo-bookings-check-overlap',
    ),
    path('settings/', demo_bookings.demo_bookings_settings, name='demo-bookings-settings'),
    path(
        'bulk-convert-to-lead/',
        demo_bookings.bulk_convert_to_lead,
        name='demo-bookings-bulk-convert-to-lead',
    ),
    path('<uuid:booking_id>/', demo_bookings.get_demo_booking, name='demo-booking-detail'),
    path('<uuid:booking_id>/update/', demo_bookings.update_demo_booking, name='demo-booking-update'),
    path('<uuid:booking_id>/delete/', demo_bookings.delete_demo_booking, name='demo-booking-delete'),
    path('<uuid:booking_id>/convert-to-lead/', demo_bookings.convert_to_lead, name='demo-booking-convert-to-lead'),
]
