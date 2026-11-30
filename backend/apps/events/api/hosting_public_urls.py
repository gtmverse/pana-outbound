from django.urls import path

from .hosting_public_views import (
    PublicAttendeeCancelView,
    PublicAttendeePortalView,
    PublicAttendeeRefundRequestView,
    PublicAttendeeTransferView,
    PublicStaffCheckInActionView,
    PublicStaffCheckinView,
    PublicStaffGuestListView,
    PublicStaffUndoCheckInView,
)

attendee_urlpatterns = [
    path('<str:code>/', PublicAttendeePortalView.as_view(), name='public-attendee-portal'),
    path('<str:code>/cancel/', PublicAttendeeCancelView.as_view(), name='public-attendee-cancel'),
    path('<str:code>/transfer/', PublicAttendeeTransferView.as_view(), name='public-attendee-transfer'),
    path('<str:code>/refund-request/', PublicAttendeeRefundRequestView.as_view(), name='public-attendee-refund-request'),
]

staff_urlpatterns = [
    path('<str:code>/', PublicStaffCheckinView.as_view(), name='public-staff-checkin'),
    path('<str:code>/guests/', PublicStaffGuestListView.as_view(), name='public-staff-guests'),
    path('<str:code>/check-in/', PublicStaffCheckInActionView.as_view(), name='public-staff-check-in'),
    path('<str:code>/undo/', PublicStaffUndoCheckInView.as_view(), name='public-staff-undo'),
]
