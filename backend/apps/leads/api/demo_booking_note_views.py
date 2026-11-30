from apps.leads.models import DemoBooking
from apps.leads.models.demo_booking_note import DemoBookingNote
from common.note_api import ModuleNoteDetailView, ModuleNoteListCreateView
from common.note_mentions import (
    DEMO_BOOKING_NOTE_ATTACHMENT_MODULE,
    emit_demo_booking_note_mentioned,
)


class DemoBookingNoteListCreateView(ModuleNoteListCreateView):
    """GET/POST /v1/{workspace_id}/demo-bookings/{booking_id}/notes/"""

    permission_module = "demo"
    note_model = DemoBookingNote
    parent_model = DemoBooking
    parent_kwarg = "booking_id"
    parent_fk_name = "booking"
    attachment_module = DEMO_BOOKING_NOTE_ATTACHMENT_MODULE
    emit_mentions = staticmethod(emit_demo_booking_note_mentioned)
    emit_parent_kwarg = "booking"


class DemoBookingNoteDetailView(ModuleNoteDetailView):
    """DELETE /v1/{workspace_id}/demo-bookings/{booking_id}/notes/{note_id}/"""

    permission_module = "demo"
    note_model = DemoBookingNote
    parent_model = DemoBooking
    parent_kwarg = "booking_id"
    parent_fk_name = "booking"
    attachment_module = DEMO_BOOKING_NOTE_ATTACHMENT_MODULE
