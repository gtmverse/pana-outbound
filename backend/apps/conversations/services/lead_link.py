"""
Link a recorded conversation to a lead afterwards: PATCH /v1/{workspace_id}/conversations/<id>/lead/.

Record first, attach the visitor later. A conversation is linked once, while it has no lead
(again only if that lead is deleted). Linking copies the lead's event onto a conversation
that has none. A finished conversation updates the lead straight away, exactly like the
post-session pass does (and, like it, never pushes to a CRM); a conversation still live or
processing only stores the lead, and the post-session pass updates it when the analysis is done.
"""
import logging

from django.db import transaction

from apps.conversations.models import Conversation
from apps.conversations.services import card_image
from apps.conversations.services.lead_sync import sync_conversation_to_lead
from apps.conversations.services.speaker_naming import apply_ai_names

logger = logging.getLogger(__name__)

# Besides whoever recorded it, these workspace roles may link a conversation to a lead.
LINK_LEAD_ROLES = ('admin', 'event_manager')


class LeadAlreadyLinked(Exception):
    """The conversation already has a lead."""


class LeadUpdateFailed(Exception):
    """Updating the lead from the conversation failed; nothing was saved."""


def may_link_lead(user, conversation, role):
    """role: the user's workspace role (WorkspaceMembership.role), or None."""
    return conversation.created_by_id == user.id or role in LINK_LEAD_ROLES


def event_mismatch(conversation):
    """The conversation has an event and its lead belongs to another event (or to none)."""
    return bool(conversation.lead_id and conversation.event_id and conversation.lead.event_id != conversation.event_id)


def _name_speakers_with_lead(conversation):
    """The visitor may now take the lead's name (never over a person's rename). Its failure never blocks the link."""
    try:
        with transaction.atomic():
            if apply_ai_names(conversation):
                conversation.save(update_fields=['speaker_names', 'speaker_meta', 'analysis', 'updated_at'])
    except Exception:
        logger.exception('Conversation %s: naming the speakers after linking failed', conversation.id)


def link_lead(conversation_id, lead, skip_fields=()):
    """
    All or nothing: the link and the lead update happen in one transaction, under the
    conversation's row lock. Raises LeadAlreadyLinked or LeadUpdateFailed. skip_fields: lead
    fields a person just decided in a form, which the AI does not fill.
    """
    try:
        with transaction.atomic():
            conversation = Conversation.objects.select_for_update().get(id=conversation_id)
            if conversation.lead_id:
                raise LeadAlreadyLinked()
            conversation.lead = lead
            # Ids from a lead that was linked before and deleted: the new lead gets its own note.
            conversation.lead_note_id = None
            conversation.lead_activity_id = None
            conversation.card_attachment_id = None  # likewise: the new lead gets its own copy of the card
            update_fields = ['lead', 'lead_note_id', 'lead_activity_id', 'card_attachment_id', 'updated_at']
            if conversation.event_id is None and lead.event_id:
                conversation.event_id = lead.event_id
                update_fields.append('event')
            conversation.save(update_fields=update_fields)
            if conversation.status == Conversation.Status.READY:
                _name_speakers_with_lead(conversation)
                sync_conversation_to_lead(conversation.id, skip_fields=skip_fields)
    except LeadAlreadyLinked:
        raise
    except Exception as exc:
        logger.exception('Conversation %s: linking lead %s failed', conversation_id, lead.id)
        raise LeadUpdateFailed(str(exc)) from exc
    # The card photographed for this conversation joins the lead's assets. Best effort and outside
    # the all-or-nothing block above: a failed copy never undoes the link (card_image.attach_to_lead).
    card_image.attach_to_lead(conversation, lead)
    return conversation
