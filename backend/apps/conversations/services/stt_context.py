"""
Soniox "context" for one recording (live and final pass): what the conversation is about, and the
names it is likely to contain, so Soniox spells them right. Format from Soniox's docs (checked
2026-10-09): {"general": [{"key", "value"}], "text": str, "terms": [str]}, at most ~10,000 characters.
Built only from our own data: the recorder, the workspace and the linked lead.
"""

BOOTH_TEXT = (
    "Trade-show booth conversation between an exhibitor's staff member and a visitor "
    "about events, leads and follow-up"
)
NOTE_TEXT = "A staff member's spoken note about a visitor (a lead) they met at a trade-show booth"
PRODUCT_TERM = 'Pana Outbound'
TERM_MAX_CHARS = 100


def _person_name(user):
    """The recorder's spoken name: User.name, else get_full_name(); never the email (nobody says it)."""
    if user is None:
        return ''
    name = getattr(user, 'name', '') or ''
    if not name and callable(getattr(user, 'get_full_name', None)):
        name = user.get_full_name() or ''
    return str(name).strip()


def _lead_name(lead):
    return (lead.display_name or f'{lead.first_name or ""} {lead.last_name or ""}').strip()


def _terms(values):
    """Distinct, non-empty, short terms in the order given (case-insensitive duplicates dropped)."""
    seen, terms = set(), []
    for value in values:
        term = ' '.join(str(value or '').split())[:TERM_MAX_CHARS]
        if term and term.casefold() not in seen:
            seen.add(term.casefold())
            terms.append(term)
    return terms


def conversation_context(conversation, note=False):
    """The context object for `conversation` (workspace, created_by and lead are read from it)."""
    workspace = conversation.workspace
    lead = conversation.lead if conversation.lead_id else None
    general = [{'key': 'domain', 'value': 'Trade show / events'}]
    if workspace is not None and workspace.name:
        general.append({'key': 'organization', 'value': workspace.name})
    terms = [_person_name(conversation.created_by), workspace.name if workspace else '', PRODUCT_TERM]
    if lead is not None:
        terms += [_lead_name(lead), lead.company]
    return {'general': general, 'text': NOTE_TEXT if note else BOOTH_TEXT, 'terms': _terms(terms)}


def context_for(conversation_id):
    """conversation_context() by id, or None when the conversation is gone."""
    from apps.conversations.models import Conversation

    conversation = (
        Conversation.objects.select_related('workspace', 'created_by', 'lead').filter(id=conversation_id).first()
    )
    if conversation is None:
        return None
    return conversation_context(conversation, note=conversation.mode == Conversation.Mode.NOTE)
