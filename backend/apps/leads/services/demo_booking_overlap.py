"""Detect overlapping demo bookings in a workspace."""

from __future__ import annotations

from apps.leads.models import DemoBooking

# Statuses that do not occupy the calendar slot for overlap purposes.
OVERLAP_EXCLUDED_STATUSES = ("cancelled", "no-show", "completed", "rescheduled")


def should_check_demo_booking_overlap(*, mode: str | None, source: str | None) -> bool:
    """Calendly enforces its own availability; skip overlap for Calendly bookings."""
    mode_val = (mode or "").strip().lower()
    source_val = (source or "").strip().lower()
    if mode_val == "calendly" or source_val == "calendly":
        return False
    return True


def find_overlapping_demo_booking(
    workspace,
    start_time,
    end_time,
    *,
    exclude_booking_id=None,
):
    """
    Return the first active demo in `workspace` whose time range overlaps
    [start_time, end_time), or None if none.
    """
    if not start_time or not end_time or end_time <= start_time:
        return None

    qs = (
        DemoBooking.objects.filter(
            workspace=workspace,
            start_time__lt=end_time,
            end_time__gt=start_time,
        )
        .exclude(status__in=OVERLAP_EXCLUDED_STATUSES)
        .select_related("rep")
        .order_by("start_time")
    )
    if exclude_booking_id:
        qs = qs.exclude(id=exclude_booking_id)
    return qs.first()


def _rep_display_name(rep) -> str:
    """Custom User uses `name`, not Django AbstractUser.get_full_name()."""
    if not rep:
        return ""
    for attr in ("name", "get_full_name", "email"):
        val = getattr(rep, attr, None)
        if callable(val):
            try:
                val = val()
            except Exception:
                continue
        if val:
            return str(val).strip()
    return ""


def overlap_conflict_payload(existing: DemoBooking) -> dict:
    rep_label = ""
    if existing.rep_id and existing.rep:
        rep_label = _rep_display_name(existing.rep)
    return {
        "error": (
            "Another demo is already scheduled during this time in this workspace. "
            "Choose a different slot."
        ),
        "code": "demo_booking_time_overlap",
        "conflict": {
            "id": str(existing.id),
            "lead_name": existing.lead_name or "",
            "start_time": existing.start_time.isoformat() if existing.start_time else "",
            "end_time": existing.end_time.isoformat() if existing.end_time else "",
            "sales_rep": rep_label,
        },
    }
