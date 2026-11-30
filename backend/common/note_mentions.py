"""Shared helpers for lead/event note mentions + attachment payloads."""

from __future__ import annotations

import logging
import uuid

from apps.events.services.event_activity import serialize_activity_actor

logger = logging.getLogger(__name__)

LEAD_NOTE_ATTACHMENT_MODULE = "lead_note"
EVENT_NOTE_ATTACHMENT_MODULE = "event_note"
DEMO_BOOKING_NOTE_ATTACHMENT_MODULE = "demo_booking_note"
EXPENSE_NOTE_ATTACHMENT_MODULE = "expense_note"
BUDGET_NOTE_ATTACHMENT_MODULE = "budget_note"


def _body_preview(note) -> str:
    preview = (note.body or "").strip()
    if len(preview) > 140:
        return preview[:137] + "…"
    return preview


def normalize_mentioned_user_ids(raw, *, workspace_id) -> list[str]:
    """Return unique active workspace member user ids from request payload."""
    if not raw:
        return []
    if not isinstance(raw, (list, tuple)):
        raise ValueError("mentioned_user_ids must be a list.")

    cleaned: list[str] = []
    seen: set[str] = set()
    for item in raw:
        try:
            uid = str(uuid.UUID(str(item)))
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Invalid user id in mentioned_user_ids: {item}") from exc
        if uid in seen:
            continue
        seen.add(uid)
        cleaned.append(uid)

    if not cleaned:
        return []

    from apps.workspaces.models import WorkspaceMembership

    valid = {
        str(uid)
        for uid in WorkspaceMembership.objects.filter(
            workspace_id=workspace_id,
            is_active=True,
            user_id__in=cleaned,
        ).values_list("user_id", flat=True)
    }
    return [uid for uid in cleaned if uid in valid]


def serialize_mentioned_users(user_ids: list | None) -> list[dict]:
    if not user_ids:
        return []
    from apps.users.models import User

    users = {str(u.id): u for u in User.objects.filter(id__in=user_ids)}
    out = []
    for uid in user_ids:
        user = users.get(str(uid))
        if not user:
            continue
        actor = serialize_activity_actor(user)
        out.append(
            {
                "id": str(user.id),
                "name": actor["name"],
                "email": actor["email"],
                "avatar_url": actor["avatar_url"],
            }
        )
    return out


def serialize_note_attachments(*, module: str, note_id) -> list[dict]:
    from apps.attachments.models import Attachment

    rows = Attachment.objects.filter(
        module=module,
        module_id=str(note_id),
    ).order_by("-created_at")
    return [
        {
            "id": str(row.id),
            "file_name": row.file_name,
            "file_size": row.file_size,
            "type": row.type,
            "mime_type": row.mime_type,
            "url": row.preview_url or "",
            "created_at": row.created_at.isoformat() if row.created_at else None,
        }
        for row in rows
    ]


def emit_lead_note_mentioned(*, workspace_id, lead, note, actor, mentioned_user_ids: list[str]):
    if not mentioned_user_ids:
        return
    try:
        from apps.notifications.emitters import emit_notification_event

        emit_notification_event(
            workspace_id=workspace_id,
            event_type="lead.note_mentioned",
            payload={
                "lead_id": str(lead.id),
                "note_id": str(note.id),
                "actor_id": str(actor.id) if actor else None,
                "mentioned_user_ids": mentioned_user_ids,
                "display_name": lead.display_name or lead.email or str(lead.id),
                "body_preview": _body_preview(note),
                "target_url": f"/events/{workspace_id}/leads/{lead.slug or lead.id}",
            },
        )
    except Exception:
        logger.exception("Failed to emit lead.note_mentioned for note %s", note.id)


def emit_event_note_mentioned(*, workspace_id, event, note, actor, mentioned_user_ids: list[str]):
    if not mentioned_user_ids:
        return
    try:
        from apps.notifications.emitters import emit_notification_event

        emit_notification_event(
            workspace_id=workspace_id,
            event_type="event.note_mentioned",
            payload={
                "event_id": str(event.id),
                "note_id": str(note.id),
                "actor_id": str(actor.id) if actor else None,
                "mentioned_user_ids": mentioned_user_ids,
                "event_name": event.name,
                "body_preview": _body_preview(note),
                "target_url": f"/events/{workspace_id}/{event.id}",
            },
        )
    except Exception:
        logger.exception("Failed to emit event.note_mentioned for note %s", note.id)


def emit_demo_booking_note_mentioned(
    *, workspace_id, booking, note, actor, mentioned_user_ids: list[str]
):
    if not mentioned_user_ids:
        return
    try:
        from apps.notifications.emitters import emit_notification_event

        emit_notification_event(
            workspace_id=workspace_id,
            event_type="demo_booking.note_mentioned",
            payload={
                "booking_id": str(booking.id),
                "note_id": str(note.id),
                "actor_id": str(actor.id) if actor else None,
                "mentioned_user_ids": mentioned_user_ids,
                "lead_name": booking.lead_name or booking.lead_email or str(booking.id),
                "body_preview": _body_preview(note),
                "target_url": f"/events/{workspace_id}/demo-bookings/{booking.id}",
            },
        )
    except Exception:
        logger.exception(
            "Failed to emit demo_booking.note_mentioned for note %s", note.id
        )


def emit_expense_note_mentioned(
    *, workspace_id, expense, note, actor, mentioned_user_ids: list[str]
):
    if not mentioned_user_ids:
        return
    try:
        from apps.notifications.emitters import emit_notification_event

        emit_notification_event(
            workspace_id=workspace_id,
            event_type="expense.note_mentioned",
            payload={
                "expense_id": str(expense.id),
                "note_id": str(note.id),
                "actor_id": str(actor.id) if actor else None,
                "mentioned_user_ids": mentioned_user_ids,
                "expense_title": expense.name or str(expense.id),
                "body_preview": _body_preview(note),
                "target_url": f"/events/{workspace_id}/expenses/{expense.id}",
            },
        )
    except Exception:
        logger.exception("Failed to emit expense.note_mentioned for note %s", note.id)


def emit_budget_note_mentioned(
    *, workspace_id, budget, note, actor, mentioned_user_ids: list[str]
):
    if not mentioned_user_ids:
        return
    try:
        from apps.notifications.emitters import emit_notification_event

        title = (budget.title or "").strip()
        if not title and getattr(budget, "event_id", None):
            try:
                title = budget.event.name
            except Exception:
                title = ""
        if not title:
            title = str(budget.id)

        emit_notification_event(
            workspace_id=workspace_id,
            event_type="budget.note_mentioned",
            payload={
                "budget_id": str(budget.id),
                "note_id": str(note.id),
                "actor_id": str(actor.id) if actor else None,
                "mentioned_user_ids": mentioned_user_ids,
                "budget_title": title,
                "body_preview": _body_preview(note),
                "target_url": f"/events/{workspace_id}/expenses/budgets/{budget.id}",
            },
        )
    except Exception:
        logger.exception("Failed to emit budget.note_mentioned for note %s", note.id)
