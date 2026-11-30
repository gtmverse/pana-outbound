"""
A new lead from a recorded conversation.

GET /v1/{workspace_id}/conversations/<id>/create-lead/ gives the lead form's starting values
(suggested_fields: every lead field the AI may fill, by the same rules the sync fills with) and
possible_matches. The lead itself is saved through the lead API: POST /v1/{workspace_id}/leads/
with source "conversation" and source_id = the conversation. The leads view checks the
conversation first (conversation_for_new_lead), then links the lead it saved, new or recaptured
(link_new_lead), in the same transaction: the summary note, activity, interest level and
empty-field fill follow exactly as for a linked lead - except for the fields the person sent,
which are theirs. If the link fails, nothing is saved.
"""
import uuid

from django.db.models import Q
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, PermissionDenied

from apps.conversations.models import Conversation
from apps.conversations.services.lead_link import LeadAlreadyLinked, LeadUpdateFailed, link_lead, may_link_lead
from apps.conversations.services.lead_sync import _as_json, _digits_only, _national, heard_values
from apps.leads.models import Lead
from apps.leads.services.lead_dedup import lead_email_match_q
from common.permissions_service import get_membership

# Every field the form shows, in form order.
FORM_FIELDS = (
    'first_name', 'last_name', 'email', 'phone', 'company', 'job_title', 'whatsapp_phone', 'website',
    'city', 'state', 'country', 'industry', 'department', 'employee_count', 'company_size',
    'interested_in', 'decision_role', 'purchase_timeline', 'deal_budget_range', 'meeting_intent',
    'customer_type', 'next_action', 'next_follow_up_date', 'tech_stack', 'additional_emails',
    'additional_phones', 'linkedin_url', 'event_interest_level', 'preferred_contact_method',
    'detailed_next_action', 'follow_up_reminder', 'consent_given', 'tags',
)
LIST_FIELDS = ('interested_in', 'additional_emails', 'additional_phones', 'tags')
NULL_FIELDS = ('employee_count', 'next_follow_up_date')  # null, not "", when unknown
BOOL_FIELDS = ('consent_given',)  # false when unknown
MAX_MATCHES = 5


class Conflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_code = 'conflict'


class LinkFailed(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = 'The lead could not be linked to the conversation, so nothing was saved. Try again.'
    default_code = 'lead_update_failed'


def _empty(field):
    if field in BOOL_FIELDS:
        return False
    return [] if field in LIST_FIELDS else None if field in NULL_FIELDS else ''


def suggested_fields(conversation):
    """
    The lead form's starting values: every FORM_FIELDS key, with what the visitor said or an
    empty value ("" / [] / null / false). The name falls back to the one in contact_details;
    the interest level is the analysis's.
    """
    heard = heard_values(conversation)
    analysis = conversation.analysis or {}
    if 'first_name' not in heard:
        contact = analysis.get('contact_details') or {}
        first, _, last = ' '.join(str(contact.get('name') or '').split()).partition(' ')
        heard = {**heard, 'first_name': first, 'last_name': heard.get('last_name') or last}
    level = (analysis.get('interest_level') or {}).get('level')
    if level:
        heard['event_interest_level'] = level
    return {field: _as_json(heard[field]) if heard.get(field) not in (None, '', []) else _empty(field)
            for field in FORM_FIELDS}


# Printed on the card, so the card's value wins over what was heard; everything else is the voice's.
CARD_FIRST = (
    'first_name', 'last_name', 'company', 'job_title', 'email', 'phone', 'website', 'linkedin_url',
    'city', 'state', 'country',
)
CONTACT_LISTS = (('email', 'additional_emails'), ('phone', 'additional_phones'))


def _contact_key(field, value):
    return _national(value) if field == 'phone' else str(value or '').strip().lower()


def merged_fields(fields, card):
    """
    The lead form's starting values from the voice (suggested_fields) and the scanned card: the card
    wins for what it prints (name, company, email, phone, ...), the voice for the rest. No email or
    phone is lost: every other one, said aloud or printed, goes in additional_emails / additional_phones,
    once each and never repeating the primary.
    """
    merged = dict(fields)
    for field in CARD_FIRST:
        if card.get(field) not in (None, '', []):
            merged[field] = card[field]
    for primary, extras in CONTACT_LISTS:
        candidates = [
            *([{'value': fields[primary]}] if fields.get(primary) else []),
            *(fields.get(extras) or []),
            *([{'value': card[primary]}] if card.get(primary) else []),
            *(card.get(extras) or []),
        ]
        seen = {_contact_key(primary, merged.get(primary))} - {''}
        items = []
        for item in candidates:
            item = item if isinstance(item, dict) else {'value': item}
            key = _contact_key(primary, item.get('value'))
            if not key or key in seen:
                continue
            seen.add(key)
            items.append({'value': item['value'], 'label': item.get('label') or 'other'} if primary == 'email'
                         else {'value': item['value'], 'type': item.get('type') or 'unknown', 'label': item.get('label') or ''})
        merged[extras] = items
    return merged


def possible_matches(conversation, fields):
    """
    Leads in the workspace that already have the email or a phone the visitor said, newest
    first, so the person can add the conversation to one of them instead of making a new lead.
    """
    query = Q()
    email = str(fields.get('email') or '').lower()
    if email:
        query |= lead_email_match_q(email) | Q(additional_emails__contains=[{'value': email}])
    leads = Lead.objects.filter(workspace_id=conversation.workspace_id)
    phones = {_national(fields.get(field)) for field in ('phone', 'whatsapp_phone')} - {''}
    if phones:
        leads = leads.annotate(phone_digits=_digits_only('phone'), whatsapp_digits=_digits_only('whatsapp_phone'))
        for national in phones:
            query |= Q(phone_digits__endswith=national) | Q(whatsapp_digits__endswith=national)
    if not query:
        return []

    matches = []
    for lead in leads.filter(query).select_related('event').order_by('-captured_at')[:MAX_MATCHES]:
        on = []
        lead_emails = {(lead.email or '').lower()} | {
            (item.get('value') or '').lower() for item in lead.additional_emails or [] if isinstance(item, dict)
        }
        if email and email in lead_emails:
            on.append('email')
        if phones & {_national(lead.phone), _national(lead.whatsapp_phone)}:
            on.append('phone')
        matches.append({
            'id': str(lead.id),
            'name': lead.display_name or f'{lead.first_name} {lead.last_name}'.strip(),
            'company': lead.company or '',
            'email': lead.email or '',
            'phone': lead.phone or '',
            'event': {'id': str(lead.event_id), 'name': lead.event.name} if lead.event_id else None,
            'matched_on': on or ['email'],  # matched through the person's email
        })
    return matches


def conversation_for_new_lead(request, workspace_id, source_id):
    """
    POST /leads/ with source "conversation": the conversation its source_id names, checked before
    anything is saved (in this workspace, the user may link it, not linked yet); raises the API
    error otherwise.
    """
    try:
        conversation_id = uuid.UUID(str(source_id or ''))
    except ValueError:
        raise serializers.ValidationError({'source_id': ['Send the conversation id when source is "conversation".']})
    conversation = Conversation.objects.filter(id=conversation_id, workspace_id=workspace_id).first()
    if conversation is None:
        raise serializers.ValidationError({'source_id': ['Conversation not found in this workspace.']})
    membership = get_membership(request.user, workspace_id)
    if not may_link_lead(request.user, conversation, membership.role if membership else None):
        raise PermissionDenied('Only whoever recorded this conversation, an admin or an event manager can add its lead.')
    if conversation.lead_id:
        raise Conflict({'detail': 'This conversation is already linked to a lead.', 'code': 'already_linked'})
    return conversation


def link_new_lead(request, conversation, lead):
    """
    Link the lead POST /leads/ just saved (new or recaptured) to its conversation, so the summary
    note, activity and empty-field fill follow as for any linked lead. The fields the person sent
    are theirs: the AI never fills them. Call it inside the transaction that saved the lead, so a
    failed link saves nothing.
    """
    try:
        link_lead(conversation.id, lead, skip_fields=set(request.data))
    except LeadAlreadyLinked:
        raise Conflict({'detail': 'This conversation is already linked to a lead.', 'code': 'already_linked'})
    except LeadUpdateFailed:
        raise LinkFailed()
