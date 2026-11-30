"""
Write a finished conversation's AI analysis onto its lead, using the lead's own features:
one LeadNote, one "conversation_recorded" LeadActivity, the interest level and the visitor's
own details (only into empty fields no person has a say in), then the existing lead-score
recompute. Safe to re-run: it updates what it wrote before and never touches what a person
wrote, changed or deleted. Nothing it writes is pushed to a CRM automatically. What it did with
each field is kept in ConversationLeadFill.
"""
import logging
import re
from contextlib import contextmanager
from datetime import datetime, time as clock
from types import SimpleNamespace
from urllib.parse import urlsplit

from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import models, transaction
from django.db.models import F, Func, Q, Value
from django.utils import timezone

from apps.conversations.models import Conversation, ConversationLeadFill
from apps.conversations.services import recording_time
from apps.conversations.services.analysis import CHOICE_OPTIONS, INTERESTED_IN_OPTIONS, field_entries
from apps.conversations.services.workspace_tags import lead_tags
from apps.leads.models import Lead
from apps.leads.models.activity import LeadActivity
from apps.leads.models.note import LeadNote
from apps.leads.services.lead_dedup import lead_email_match_q
from apps.leads.services.lead_notes import add_lead_note, update_lead_note_body
from apps.leads.services.lead_scoring import maybe_recompute_lead_scores_after_update
from apps.leads.validators import normalize_lead_website
from common.phone import normalize_phone_digits

logger = logging.getLogger(__name__)

# Voice notes log the same action on purpose: _interest_locked treats any other action as a person.
ACTIVITY_ACTION = 'conversation_recorded'
NOTE_TITLE = 'AI conversation summary'
VOICE_NOTE_TITLE = 'AI voice note summary'
NOTE_SUMMARY_LINES = 2
NOTE_NEXT_STEPS = 3
SUMMARY_LINE_CHARS = 200
NEXT_STEP_CHARS = 80
INTEREST_FIELD = 'event_interest_level'

# Older analyses have no "lead_fields": their contact_details key -> Lead field.
CONTACT_FIELDS = (('company', 'company'), ('email', 'email'), ('phone', 'phone'), ('role', 'job_title'))
# Every Lead field the AI may fill, in the order they are reported.
FIELD_LABELS = {
    'company': 'company', 'email': 'email', 'phone': 'phone', 'job_title': 'job title',
    'last_name': 'last name', 'whatsapp_phone': 'WhatsApp number', 'website': 'website',
    'city': 'city', 'state': 'state', 'country': 'country', 'industry': 'industry', 'department': 'department',
    'employee_count': 'employee count', 'company_size': 'company size', 'interested_in': 'interested in',
    'decision_role': 'decision role', 'purchase_timeline': 'purchase timeline', 'deal_budget_range': 'budget',
    'meeting_intent': 'meeting intent', 'customer_type': 'customer type', 'next_action': 'next action',
    'next_follow_up_date': 'next follow-up date', 'tech_stack': 'current tool',
    'linkedin_url': 'LinkedIn', 'preferred_contact_method': 'preferred contact method',
    'detailed_next_action': 'next step details', 'tags': 'tags',
    'additional_emails': 'another email', 'additional_phones': 'another phone',
}
# A lead keeps one primary email / phone and a list of extras: a different one heard goes there.
EXTRA_LISTS = {'email': 'additional_emails', 'phone': 'additional_phones', 'whatsapp_phone': 'additional_phones'}
# Fields a person sees in the "add to an existing lead" preview, in form order.
PREVIEW_FIELDS = ('first_name', *(field for field in FIELD_LABELS if field not in EXTRA_LISTS.values()))
TEXT_FIELD_CHARS = 150  # Lead.company / Lead.job_title / Lead.last_name max_length
PLACE_FIELD_CHARS = 100  # city, state, country, industry, department
TECH_STACK_CHARS = 255
LINKEDIN_CHARS = 500  # Lead.linkedin_url max_length
NEXT_ACTION_CHARS = 300  # Lead.detailed_next_action max_length
# Offered in the new-lead form only: a person decides these, so the sync never writes them to a lead.
FORM_ONLY_FIELDS = ('consent_given', 'follow_up_reminder')
# Judged by the AI from the whole conversation rather than said by one speaker: no speaker check.
# A follow-up date is agreed between both sides ("Can I call you Monday?" - "Yes"): whoever said the day.
NO_SPEAKER_FIELDS = ('tags', 'next_follow_up_date')
# List fields: new items join what the lead already lists.
LIST_FIELDS = ('interested_in', 'tags')
PHONE_MAX_DIGITS = 15  # E.164
NATIONAL_DIGITS = 10  # compare phones on these, so a missing or wrong country code still matches
MIN_CONFIDENCE = 0.8  # below this the AI's own confidence says it is unsure: not filled
MAX_EMPLOYEES = 10_000_000
# Lead.company_size buckets (their labels say the ranges), from a stated headcount.
COMPANY_SIZES = ((10, 'startup'), (50, 'smb'), (500, 'mid_market'), (None, 'enterprise'))
LOCATION_FIELDS = ('city', 'state', 'country')
FOLLOW_UP_DEFAULT_TIME = clock(9, 0)  # a date said without a time: 09:00, like the lead form
PHONE_FIELDS = ('phone', 'whatsapp_phone')
BUDGET_LINE_CHARS = 120


def _clip(text, limit):
    text = ' '.join(str(text or '').split())
    return text if len(text) <= limit else text[:limit - 1].rstrip() + '…'


def _summary_lines(analysis):
    return [_clip(line, SUMMARY_LINE_CHARS) for line in str((analysis or {}).get('summary') or '').splitlines()
            if line.strip()]


def _is_voice_note(conversation):
    return conversation.mode == Conversation.Mode.NOTE


def note_body(analysis, voice_note=False):
    """
    The lead note for an analysis: title, two summary lines, the budget as said (the lead's budget
    field only takes US dollars), up to three next steps. '' without a summary or when there was
    nothing to summarise: an empty note is never written to a lead.
    """
    lines = _summary_lines(analysis)
    if not lines or (analysis or {}).get('nothing_to_summarise'):
        return ''
    body = [VOICE_NOTE_TITLE if voice_note else NOTE_TITLE, *lines[:NOTE_SUMMARY_LINES]]
    budget = (analysis or {}).get('budget_as_said')
    if budget:
        body.append('Budget mentioned: ' + _clip(budget, BUDGET_LINE_CHARS))
    steps = [_clip(step, NEXT_STEP_CHARS) for step in (analysis or {}).get('action_items') or [] if str(step).strip()]
    if steps:
        body.append('Next steps: ' + '; '.join(steps[:NOTE_NEXT_STEPS]))
    return '\n'.join(body)


@contextmanager
def no_automatic_crm_push():
    """
    Staff check an AI-updated lead and push it with "Push to CRM" themselves, so nothing the AI
    writes (note, interest level, contact details) is pushed automatically. The CRM signal
    handlers (HubSpot lead and note, Pipedrive, Salesforce, Zoho) already skip their push while
    crm_sync_guard is active; the guard is thread-local, so only this sync is affected.
    """
    # Imported here like the lead signals do: the crm_sync package loads the CRM sync engine.
    from apps.integrations.services.crm_sync.sync_guard import crm_sync_guard, is_syncing_contacts

    if is_syncing_contacts():
        # Already inside a CRM sync: its guard covers us, and leaving ours must not switch it off.
        yield
        return
    with crm_sync_guard():
        yield


def sync_conversation_to_lead(conversation_id, previous_analysis=None, skip_fields=()):
    """
    Apply the conversation's analysis to its lead. Returns what was done, or None when there
    is no lead or no summary. All lead writes happen in one transaction: an error leaves the
    lead exactly as it was.

    previous_analysis is the analysis this conversation had before the current run; the note
    is only rewritten while it still holds the text written from it (i.e. no person edited it).
    skip_fields: fields a person just set (or left empty) in a form, which the AI leaves alone.
    """
    with no_automatic_crm_push(), transaction.atomic():
        conversation = Conversation.objects.select_for_update(of=('self',)).select_related('event').get(
            id=conversation_id,
        )
        voice_note = _is_voice_note(conversation)
        body = note_body(conversation.analysis, voice_note)
        if not conversation.lead_id or not body:
            return None
        lead = Lead.objects.select_for_update().get(id=conversation.lead_id)
        notes_before = lead.notes or ''

        changes, remarks = {}, []
        result = {'note': _sync_note(conversation, lead, body, note_body(previous_analysis, voice_note))}
        level_change, result['interest_level'] = _sync_interest_level(lead, conversation)
        if level_change:
            changes[INTEREST_FIELD] = level_change
        filled, result['contacts'] = _sync_fields(lead, conversation, remarks, skip_fields)
        changes.update(filled)
        _sync_activity(conversation, lead, changes, remarks)

        changed = set(changes)
        if (lead.notes or '') != notes_before:
            changed.add('notes')
        result['score_recomputed'] = bool(changed) and maybe_recompute_lead_scores_after_update(
            lead, changed, workspace=lead.workspace, event=lead.event,
        ) is not None

        conversation.save(update_fields=['lead_note_id', 'lead_activity_id', 'updated_at'])
    logger.info('Conversation %s: lead %s updated: %s', conversation_id, lead.id, result)
    return result


def _sync_note(conversation, lead, body, previous_body):
    if not conversation.lead_note_id:
        # add_lead_note mirrors into Lead.notes exactly like a note added in the app.
        note = add_lead_note(lead=lead, body=body, created_by=conversation.created_by)
        conversation.lead_note_id = note.id
        return 'created'

    note = LeadNote.objects.filter(id=conversation.lead_note_id, lead=lead).first()
    if note is None:
        return 'kept: deleted by a person'
    current = (note.body or '').strip()
    if current == body:
        return 'unchanged'
    if current != previous_body:
        return 'kept: edited by a person'

    note.lead = lead  # one Lead instance, so the mirror below sees what update_lead_note_body saved
    update_lead_note_body(note=note, body=body)  # same path as editing a note in the app
    legacy = lead.notes or ''
    if previous_body and previous_body in legacy:
        # With several notes, update_lead_note_body leaves Lead.notes alone; swap our old text out.
        lead.notes = legacy.replace(previous_body, body)
        lead.save(update_fields=['notes', 'updated_at'])
    return 'updated'


def _field_history(lead, field):
    """Activities that recorded a change to `field`, newest first."""
    return list(
        LeadActivity.objects.filter(lead=lead, changes__has_key=field)
        .order_by('-created_at')
        .only('action', 'changes')
    )


# --- interest level ---------------------------------------------------------------------------

def _interest_locked(lead, current):
    """
    Why the AI may not write the interest level, or '' when it may. Once a person (or another
    capture path) has set or cleared it, the AI never writes it again; it may only replace a
    value it wrote itself and nobody changed since. Paths that log no activity (recapture,
    Attio sync) change the value, which makes it no longer the AI's.
    """
    history = _field_history(lead, INTEREST_FIELD)
    if any(activity.action != ACTIVITY_ACTION for activity in history):
        return 'a person set or cleared it'
    if not current:
        return 'cleared after the AI set it' if history else ''
    if not history:
        return 'set before any recorded change'  # e.g. chosen at card scan
    if (history[0].changes.get(INTEREST_FIELD) or {}).get('new') != current:
        return 'changed by a person'
    return ''


def _sync_interest_level(lead, conversation):
    """Returns ((old, new) or None, outcome)."""
    level = ((conversation.analysis or {}).get('interest_level') or {}).get('level')
    current = lead.event_interest_level or None
    if not level:
        return None, 'kept: no level in the analysis'
    if level == current:
        return None, 'unchanged'
    locked = _interest_locked(lead, current)
    if locked:
        return None, f'kept: {locked}'
    lead.event_interest_level = level
    lead.save(update_fields=[INTEREST_FIELD, 'updated_at'])
    return (current, level), 'set'


# --- contact details --------------------------------------------------------------------------

def _text_cleaner(limit):
    def clean(raw, ctx=None):
        text = ' '.join(str(raw or '').split())[:limit].strip()
        return (text, '') if text else (None, 'empty')
    return clean


clean_text = _text_cleaner(TEXT_FIELD_CHARS)


def clean_email(raw, ctx=None):
    """
    A valid, lower-cased address, or (None, reason). Spoken forms are turned into an address
    only when unambiguous: one "at" (or "at the rate"), "dot" for ".", and nothing left over
    that would need a guess - "rahul at acme expos dot com" is rejected, not glued together.
    """
    text = ' '.join(str(raw or '').lower().split())
    if not text:
        return None, 'empty'
    words = re.sub(r'([@.])', r' \1 ', text).split()
    tokens, i = [], 0
    while i < len(words):
        if words[i] == 'at':
            i += 3 if words[i + 1:i + 3] == ['the', 'rate'] else 1
            if words[i - 1] == 'rate' and words[i:i + 1] == ['of']:
                i += 1
            tokens.append('@')
            continue
        tokens.append('.' if words[i] == 'dot' else words[i])
        i += 1
    symbols = ('@', '.')
    adjacent_words = any(a not in symbols and b not in symbols for a, b in zip(tokens, tokens[1:]))
    if tokens.count('@') != 1 or adjacent_words or tokens[0] in symbols or tokens[-1] in symbols:
        return None, 'not a clear email address'
    email = ''.join(tokens)
    try:
        validate_email(email)
    except ValidationError:
        return None, 'not a valid email address'
    return email, ''


def clean_phone(raw, ctx=None):
    """+<country><number> via the project's shared normaliser, or (None, reason)."""
    text = str(raw or '').strip()
    if re.search(r'[a-z]', text, re.IGNORECASE):
        return None, 'not a valid number'
    digits = normalize_phone_digits(text)
    if not digits or len(digits) > PHONE_MAX_DIGITS:
        return None, 'not a valid number'
    return f'+{digits}', ''


def clean_website(raw, ctx=None):
    """A site as said ("acme dot com") made a URL by the leads normaliser, or (None, reason)."""
    text = re.sub(r'\s+dot\s+', '.', ' '.join(str(raw or '').split()), flags=re.IGNORECASE)
    url = normalize_lead_website(text)
    return (url, '') if url and '.' in urlsplit(url).netloc else (None, 'not a valid website')


def clean_employee_count(raw, ctx=None):
    """A stated headcount as a whole number ("1,200" or 1200), or (None, reason). Never a range or "about"."""
    if isinstance(raw, bool):
        return None, 'not a whole number'
    if isinstance(raw, float) and raw.is_integer():
        raw = int(raw)
    text = str(raw if raw is not None else '').strip()
    if not re.fullmatch(r'\d{1,3}(,\d{3})+|\d+', text):
        return None, 'not a whole number'
    count = int(text.replace(',', ''))
    return (count, '') if 1 <= count <= MAX_EMPLOYEES else (None, 'not a plausible headcount')


def _choice_cleaner(field):
    def clean(raw, ctx=None):
        value = str(raw or '').strip().lower()
        return (value, '') if value in CHOICE_OPTIONS[field] else (None, 'not one of the options')
    return clean


def clean_interested_in(raw, ctx=None):
    picked = []
    for item in raw if isinstance(raw, list) else [raw]:
        option = str(item or '').strip().lower()
        if option in INTERESTED_IN_OPTIONS and option not in picked:
            picked.append(option)
    return (picked, '') if picked else (None, 'not one of the options')


def clean_follow_up(raw, ctx=None):
    """
    "YYYY-MM-DD" (09:00, like the lead form) or "YYYY-MM-DD HH:MM", read in the recorder's
    timezone, on or after the recording day and within a year. No timezone: no date.
    """
    zone, recorded = getattr(ctx, 'zone', None), getattr(ctx, 'recorded', None)
    if not zone or not recorded:
        return None, 'no timezone to read the date in'
    day_text, _, time_text = str(raw or '').strip().replace('T', ' ').partition(' ')
    day = recording_time.parse_date(day_text)
    at = recording_time.parse_time(time_text) if time_text.strip() else FOLLOW_UP_DEFAULT_TIME
    if at is None or not recording_time.plausible_day(day, recorded):
        return None, 'not a plausible date'
    return recording_time.local_moment(day, at, zone), ''


def clean_linkedin(raw, ctx=None):
    """A LinkedIn profile URL, from a URL as said or a bare handle ("arun-kumar"), or (None, reason)."""
    text = re.sub(r'\s+dot\s+', '.', ' '.join(str(raw or '').split()), flags=re.IGNORECASE)
    if re.fullmatch(r'[A-Za-z0-9-]{3,100}', text):
        return f'https://www.linkedin.com/in/{text}', ''
    url = normalize_lead_website(text)
    if url and 'linkedin.com' in urlsplit(url).netloc.lower():
        return url[:LINKEDIN_CHARS], ''
    return None, 'not a LinkedIn profile'


def clean_consent(raw, ctx=None):
    return (True, '') if raw is True else (None, 'not a clear yes')


def clean_tags(raw, ctx=None):
    """The workspace's tags for these titles ({"tag_id", "title", "color"}); never a new tag."""
    tags = lead_tags(getattr(ctx, 'workspace_id', None), raw if isinstance(raw, list) else [raw])
    return (tags, '') if tags else (None, 'not a workspace tag')


CLEANERS = {
    'first_name': clean_text,
    'company': clean_text,
    'email': clean_email,
    'phone': clean_phone,
    'job_title': clean_text,
    'last_name': clean_text,
    'whatsapp_phone': clean_phone,
    'website': clean_website,
    **{field: _text_cleaner(PLACE_FIELD_CHARS) for field in (*LOCATION_FIELDS, 'industry', 'department')},
    'employee_count': clean_employee_count,
    'interested_in': clean_interested_in,
    **{field: _choice_cleaner(field) for field in CHOICE_OPTIONS},
    'next_follow_up_date': clean_follow_up,
    'tech_stack': _text_cleaner(TECH_STACK_CHARS),
    'linkedin_url': clean_linkedin,
    'detailed_next_action': _text_cleaner(NEXT_ACTION_CHARS),
    'consent_given': clean_consent,
    'tags': clean_tags,
}


def _national(phone):
    digits = re.sub(r'\D', '', str(phone or ''))
    return digits[-NATIONAL_DIGITS:] if len(digits) >= NATIONAL_DIGITS else ''


def _lower(value):
    return ' '.join(str(value or '').lower().split())


def _host(url):
    text = str(url or '').strip().lower()
    return urlsplit(text if '//' in text else f'//{text}').netloc.removeprefix('www.')


def _matches_team(workspace_id, offered):
    """
    True when an offered value is a workspace member's own email, phone, WhatsApp number or
    company, or the offered website is on a member's email domain.
    """
    from apps.users.models import BusinessCard
    from apps.workspaces.models import Workspace, WorkspaceMembership

    emails, phones, companies = set(), set(), set()
    members = WorkspaceMembership.objects.filter(workspace_id=workspace_id, is_active=True, user__isnull=False)
    for email, phone in members.values_list('user__email', 'user__phone'):
        emails.add(_lower(email))
        phones.add(_national(phone))
    cards = BusinessCard.objects.filter(workspace_id=workspace_id).values_list(
        'work_email', 'invited_email', 'phone_number', 'company_name',
    )
    for work_email, invited_email, phone, company in cards:
        emails.update((_lower(work_email), _lower(invited_email)))
        phones.add(_national(phone))
        companies.add(_lower(company))
    companies.add(_lower(Workspace.objects.filter(id=workspace_id).values_list('name', flat=True).first()))
    emails.discard('')
    phones.discard('')
    companies.discard('')

    email = clean_email(offered['email'])[0] if offered.get('email') else ''
    website = clean_website(offered['website'])[0] if offered.get('website') else ''
    domains = {address.rsplit('@', 1)[1] for address in emails if '@' in address}
    return (
        bool(email and email in emails)
        or any(offered.get(field) and _national(offered[field]) in phones for field in PHONE_FIELDS)
        or bool(offered.get('company') and _lower(offered['company']) in companies)
        or bool(website and _host(website) in domains)
    )


def _digits_only(field):
    return Func(F(field), Value(r'\D'), Value(''), Value('g'), function='regexp_replace',
                output_field=models.CharField())


def _duplicate_lead(lead, field, value):
    """Another lead in the workspace (not the same person) that already has this email or phone."""
    others = Lead.objects.filter(workspace_id=lead.workspace_id).exclude(id=lead.id).exclude(person_id=lead.person_id)
    if field == 'email':
        return others.filter(lead_email_match_q(value)).order_by('-captured_at').first()
    if field in PHONE_FIELDS:
        national = _national(value)
        return (
            others.annotate(phone_digits=_digits_only('phone'), whatsapp_digits=_digits_only('whatsapp_phone'))
            .filter(Q(phone_digits__endswith=national) | Q(whatsapp_digits__endswith=national))
            .order_by('-captured_at')
            .first()
        )
    return None


def _offered_fields(conversation):
    """
    {field: {"value", "confidence", "said_by"}}: the analysis's lead_fields, plus contact_details
    for the contact fields lead_fields lacks (all an older analysis has; no confidence there).
    """
    analysis = conversation.analysis or {}
    details = analysis.get('contact_details') or {}
    offered = {
        field: {'value': details[key], 'confidence': None, 'said_by': details.get('said_by')}
        for key, field in CONTACT_FIELDS if details.get(key)
    }
    lead_fields = analysis.get('lead_fields') or {}
    for field in lead_fields:
        entries = [entry for entry in field_entries(lead_fields, field) if entry.get('value') not in (None, '', [])]
        if field not in CLEANERS or not entries:
            continue
        if field == 'tags':
            # One entry for the list: the AI's least sure tag decides.
            sure = [entry['confidence'] for entry in entries if entry.get('confidence') is not None]
            offered[field] = {'value': [entry['value'] for entry in entries], 'said_by': None,
                              'confidence': min(sure) if sure else None}
        else:
            offered[field] = entries[0]  # the main one; more emails / phones: _more_offered
    return offered


def _more_offered(conversation):
    """{"email" / "phone": [entries]}: every address or number said after the main one."""
    lead_fields = (conversation.analysis or {}).get('lead_fields') or {}
    more = {field: field_entries(lead_fields, field)[1:] for field in ('email', 'phone')}
    return {field: entries for field, entries in more.items() if entries}


def _current(lead, field):
    if field == 'decision_role':
        # decision_maker alone (an older capture) already says the role.
        return lead.decision_role or ('decision_maker' if lead.decision_maker else '')
    return getattr(lead, field, None)


def _is_empty(value):
    return value is None or value == '' or value == []


def _compare_key(field, value, ctx):
    if field in PHONE_FIELDS:
        return _national(value) or _lower(value)
    if field == 'website':
        return _host(value)
    if field == 'next_follow_up_date' and isinstance(value, datetime):
        return value.astimezone(ctx.zone or timezone.utc).replace(second=0, microsecond=0)
    if field == 'employee_count':
        return int(value)
    return _lower(value)


def _list_key(item):
    """An interest, or a tag by its title."""
    return _lower(item.get('title') if isinstance(item, dict) else item)


def _differs(field, current, value, ctx):
    if field in LIST_FIELDS:
        # The AI heard an interest (or a tag fits) that the lead doesn't list.
        return not {_list_key(item) for item in value} <= {_list_key(item) for item in current or []}
    try:
        return _compare_key(field, current, ctx) != _compare_key(field, value, ctx)
    except (TypeError, ValueError):
        return True


def _display(value, ctx):
    if isinstance(value, list):
        return ', '.join(item.get('title', '') if isinstance(item, dict) else str(item) for item in value)
    if isinstance(value, datetime):
        return f'{value.astimezone(ctx.zone) if ctx.zone else value:%Y-%m-%d %H:%M}'
    return str(value)


def _as_json(value):
    return value.isoformat() if isinstance(value, datetime) else value


def company_size_for(count):
    return next(size for limit, size in COMPANY_SIZES if limit is None or count <= limit)


def _first_word(name):
    return _lower(name).split(' ')[0] if _lower(name) else ''


def _usable_value(field, entry, visitor, voice_note, ctx):
    """(cleaned value, '') when the visitor clearly said it and the AI was sure, else (None, reason)."""
    if not voice_note and field not in NO_SPEAKER_FIELDS and entry.get('said_by') != visitor:
        return None, 'said by someone else' if entry.get('said_by') else 'speaker unclear'
    if entry.get('confidence') is not None and entry['confidence'] < MIN_CONFIDENCE:
        return None, 'AI was unsure'
    return CLEANERS[field](entry['value'], ctx)


class _FieldSync:
    """One run's decisions for one lead: what to fill, what to report, what to record."""

    def __init__(self, lead, conversation, remarks, visitor, ctx):
        self.lead, self.conversation, self.remarks = lead, conversation, remarks
        self.visitor, self.ctx = visitor, ctx
        self.voice_note = _is_voice_note(conversation)
        self.filled, self.side, self.extras, self.skipped, self.conflicts, self.rows = {}, {}, {}, [], [], []
        self.ai_filled, self.ai_values = set(), set()
        own = ConversationLeadFill.objects.filter(
            lead=lead, outcome__in=(ConversationLeadFill.Outcome.FILLED, ConversationLeadFill.Outcome.ADDED),
        ).values_list('field', 'outcome', 'value')
        for field, outcome, value in own:
            if outcome == ConversationLeadFill.Outcome.FILLED:
                self.ai_filled.add(field)
            # Every value the AI ever wrote here: one a person has since removed is not written again.
            for item in value if isinstance(value, list) else [value]:
                self.ai_values.add((self._list_for(field), self._key(field, item)))

    def record(self, field, outcome, value, entry, reason=''):
        if outcome == ConversationLeadFill.Outcome.ADDED:
            # One "added" row per field, holding every value added (a field may get several).
            items = value if isinstance(value, list) else [value]
            row = next((row for row in self.rows if (row['field'], row['outcome']) == (field, outcome)), None)
            if row:
                row['value'] = [*row['value'], *map(_as_json, items)]
                return
            value = items
        self.rows.append({
            'field': field, 'outcome': outcome, 'reason': reason[:120],
            'value': [_as_json(item) for item in value] if isinstance(value, list) else _as_json(value),
            'confidence': entry.get('confidence'), 'said_by': entry.get('said_by') or '',
        })

    def skip(self, field, label, entry, reason):
        self.skipped.append(f'{label} ({reason})')
        self.record(field, ConversationLeadFill.Outcome.SKIPPED, entry.get('value'), entry, reason)

    def usable(self, field, label, entry, quiet=False):
        """
        The cleaned value when the visitor clearly said it and the AI was sure, else None, with
        the reason noted (quiet: not noted, for a value that is only compared).
        """
        value, reason = _usable_value(field, entry, self.visitor, self.voice_note, self.ctx)
        if not reason:
            return value
        if not quiet:
            self.skip(field, label, entry, reason)
        return None

    def offer(self, field, entry):
        """Fill `field` if it is empty and nobody ever had a say in it; otherwise report a different value."""
        label = FIELD_LABELS[field]
        current = _current(self.lead, field)
        if not _is_empty(current):
            # Never overwrite: a person's value or an earlier recording's stays. A different email or
            # phone goes beside it, new interests join the list, any other difference is reported.
            value = self.usable(field, label, entry, quiet=True)
            if value is None:
                return
            if not _differs(field, current, value, self.ctx):
                if field == 'employee_count':
                    self._offer_company_size(value, entry)
            elif field in EXTRA_LISTS:
                self._add_extra(field, value, entry)
            elif field in LIST_FIELDS:
                self._add_items(field, current, value, entry)
            else:
                self.conflicts.append(f'AI heard a different {label}: {_display(value, self.ctx)} — check it.')
                self.record(field, ConversationLeadFill.Outcome.CONFLICT, value, entry)
            return
        history = _field_history(self.lead, field)
        if any(activity.action != ACTIVITY_ACTION for activity in history):
            self.skip(field, label, entry, 'a person changed or cleared it before')
            return
        if history or field in self.ai_filled:
            # Empty, yet the AI filled it once (its own activity or fill row): someone cleared it.
            self.skip(field, label, entry, 'cleared after the AI filled it')
            return
        value = self.usable(field, label, entry)
        if value is None:
            return
        if field in ('email', *PHONE_FIELDS):
            duplicate = _duplicate_lead(self.lead, field, value)
            if duplicate:
                name = duplicate.display_name or duplicate.email or 'another lead'
                self.remarks.append(f'Possible duplicate: {label} also on lead {name} (#{duplicate.slug}).')
                self.record(field, ConversationLeadFill.Outcome.SKIPPED, value, entry, 'possible duplicate')
                return
        self.filled[field] = (None, value)
        self.record(field, ConversationLeadFill.Outcome.FILLED, value, entry)
        if field == 'employee_count':
            self._offer_company_size(value, entry)

    @staticmethod
    def _list_for(field):
        """The list a value of `field` lives in when it is an extra: emails, phones, or the field itself."""
        return EXTRA_LISTS.get(field, field)

    @staticmethod
    def _key(field, value):
        """How two values of `field` (or two entries of its list) are compared."""
        if field in LIST_FIELDS:
            return _list_key(value)
        if isinstance(value, dict):
            value = value.get('value')
        if field in PHONE_FIELDS or field == 'additional_phones':
            return _national(value) or _lower(value)
        return _lower(value)

    def _known(self, list_field):
        """The lead's values for an extras list, as keys: primaries and extras, with this run's additions."""
        entries = self.extras.get(list_field, getattr(self.lead, list_field, None) or [])
        keys = {self._key(list_field, entry) for entry in entries}
        primaries = ('email',) if list_field == 'additional_emails' else PHONE_FIELDS
        for field in primaries:
            keys.add(self._key(field, getattr(self.lead, field, None)))
            if field in self.filled:  # filled by this run, not yet on the lead
                keys.add(self._key(field, self.filled[field][1]))
        keys.discard('')
        return keys

    def _add_extra(self, field, value, entry):
        """A different email or phone than the lead's own: add it to the lead's extras, once."""
        label = FIELD_LABELS[field]
        list_field = EXTRA_LISTS[field]
        key = self._key(field, value)
        if key in self._known(list_field):
            return  # the lead already has it, as its own or as an extra
        if (list_field, key) in self.ai_values:
            self.skip(field, label, entry, 'removed by a person after the AI added it')
            return
        duplicate = _duplicate_lead(self.lead, field, value)
        if duplicate:
            name = duplicate.display_name or duplicate.email or 'another lead'
            self.remarks.append(f'Possible duplicate: {label} also on lead {name} (#{duplicate.slug}).')
            self.record(field, ConversationLeadFill.Outcome.SKIPPED, value, entry, 'possible duplicate')
            return
        if field == 'email':
            item = {'value': value, 'label': 'other'}
        else:
            item = {'value': value, 'type': 'whatsapp' if field == 'whatsapp_phone' else 'unknown', 'label': ''}
        before = list(getattr(self.lead, list_field, None) or [])
        self.extras[list_field] = [*self.extras.get(list_field, before), item]
        self.record(field, ConversationLeadFill.Outcome.ADDED, value, entry)

    def _add_items(self, field, current, value, entry):
        """
        Interests the AI heard (or workspace tags that fit) that the lead doesn't list yet join
        its list - never one a person removed.
        """
        listed = {_list_key(item) for item in current}
        new = [item for item in value if _list_key(item) not in listed and (field, _list_key(item)) not in self.ai_values]
        if new:
            self.extras[field] = [*current, *new]
            self.record(field, ConversationLeadFill.Outcome.ADDED, new, entry)

    def run(self, offered, skip_fields=(), more=None):
        """more: {"email" / "phone": [entries]}, the addresses or numbers said after the main one."""
        offered = {field: entry for field, entry in offered.items() if field not in skip_fields}
        name_matches = self._check_name(offered)
        for field in FIELD_LABELS:
            entry = offered.get(field)
            if not entry or field == 'company_size':
                continue  # company_size only follows a stated headcount
            if field == 'last_name' and not name_matches:
                continue  # not known to be this lead's surname; _check_name said why
            self.offer(field, entry)
        for field, entries in (more or {}).items():
            if field in skip_fields or EXTRA_LISTS[field] in skip_fields:
                continue
            for entry in entries:
                value = self.usable(field, FIELD_LABELS[field], entry)
                if value is not None:
                    self._add_extra(field, value, entry)
        self._side_fields()

    def _check_name(self, offered):
        """True when the spoken first name is the lead's, so the spoken last name is theirs too."""
        first, last = offered.get('first_name'), offered.get('last_name')
        if not first and not last:
            return False
        spoken = self.usable('first_name', 'first name', first) if first else None
        if spoken is None:
            if last and first is None:
                self.skip('last_name', FIELD_LABELS['last_name'], last, 'first name not heard to match the lead')
            return False
        if _first_word(spoken) == _first_word(self.lead.first_name):
            return True
        heard = ' '.join(filter(None, [spoken, (last or {}).get('value')]))
        self.conflicts.append(f'AI heard a different name: {heard} — check it.')
        self.record('first_name', ConversationLeadFill.Outcome.CONFLICT, heard, first)
        return False

    def _offer_company_size(self, count, entry):
        """company_size is the bucket of the headcount the visitor stated, when it is empty."""
        if not _is_empty(self.lead.company_size) or 'company_size' in self.filled:
            return
        if _field_history(self.lead, 'company_size') or 'company_size' in self.ai_filled:
            return
        size = company_size_for(count)
        self.filled['company_size'] = (None, size)
        self.record('company_size', ConversationLeadFill.Outcome.FILLED, size, entry)

    def _side_fields(self):
        """Fields that follow a filled one, as the lead form keeps them."""
        role = self.filled.get('decision_role')
        if role and role[1] == 'decision_maker' and not self.lead.decision_maker:
            self.side['decision_maker'] = (False, True)
        if any(field in self.filled for field in LOCATION_FIELDS) and not self.lead.location_source:
            self.side['location_source'] = ('', 'contact')


AI_OWN = (ConversationLeadFill.Outcome.FILLED, ConversationLeadFill.Outcome.ADDED)


def _record_fills(conversation, lead, rows):
    """
    Keep this run's rows; a "filled" or "added" row is never replaced or removed (it marks the
    value as the AI's, so it is never written again once a person removes it).
    """
    kept = set()
    for row in rows:
        kept.add((row['field'], row['outcome']))
        keys = {'conversation': conversation, 'lead': lead, 'field': row['field'], 'outcome': row['outcome']}
        defaults = {key: row[key] for key in ('value', 'reason', 'confidence', 'said_by')}
        if row['outcome'] == ConversationLeadFill.Outcome.ADDED:
            fill, created = ConversationLeadFill.objects.get_or_create(**keys, defaults=defaults)
            earlier = fill.value if isinstance(fill.value, list) else [fill.value]
            merged = [*earlier, *(item for item in row['value'] if item not in earlier)]
            if not created and merged != earlier:
                fill.value = merged  # every value ever added stays: none is added again once removed
                fill.save(update_fields=['value', 'updated_at'])
        elif row['outcome'] == ConversationLeadFill.Outcome.FILLED:
            ConversationLeadFill.objects.get_or_create(**keys, defaults=defaults)
        else:
            ConversationLeadFill.objects.update_or_create(**keys, defaults=defaults)
    stale = ConversationLeadFill.objects.filter(conversation=conversation, lead=lead).exclude(outcome__in=AI_OWN)
    stale_ids = [row.id for row in stale.only('id', 'field', 'outcome') if (row.field, row.outcome) not in kept]
    if stale_ids:
        ConversationLeadFill.objects.filter(id__in=stale_ids).delete()


def _visitor_and_ctx(conversation):
    """(who the visitor is - None in a voice note, which has one voice - , how values are read: dates, tags)."""
    voice_note = _is_voice_note(conversation)
    visitor = None if voice_note else ((conversation.analysis or {}).get('contact_details') or {}).get('said_by')
    ctx = SimpleNamespace(
        zone=recording_time.conversation_zone(conversation), recorded=recording_time.recorded_local(conversation),
        workspace_id=conversation.workspace_id,
    )
    return visitor, ctx


def _blocked(conversation, offered, workspace_id):
    """(why none of the offered details may be used, the run's outcome), or None when they may."""
    visitor, _ = _visitor_and_ctx(conversation)
    if not _is_voice_note(conversation) and not visitor:
        return 'speaker unclear', 'kept: speaker unclear'
    if _matches_team(workspace_id, {field: entry['value'] for field, entry in offered.items()}):
        return "they matched a team member's own details", 'kept: matched a team member'
    return None


def _plan_fields(lead, conversation, remarks, skip_fields=()):
    """
    (the run's decisions, outcome): what the AI would do with each field of `lead`, without
    writing anything. No decisions (None) when there is nothing usable.
    """
    offered = _offered_fields(conversation)
    if not offered:
        return None, 'none in the analysis'
    blocked = _blocked(conversation, offered, lead.workspace_id)
    if blocked:
        remarks.append(f'Not added: contact details ({blocked[0]}).')
        return None, blocked[1]
    visitor, ctx = _visitor_and_ctx(conversation)
    sync = _FieldSync(lead, conversation, remarks, visitor, ctx)
    sync.run(offered, skip_fields, _more_offered(conversation))
    return sync, ''


def _sync_fields(lead, conversation, remarks, skip_fields=()):
    """
    Fill empty lead fields with what the visitor said about themselves - or, in a voice note,
    what the staff member said about the visitor (only one voice, so no speaker check). Never
    overwrites: a different email or phone is added to the lead's extras, new interests join
    its list, any other different value is only reported ("AI heard a different ..."). Never
    refills a field with any recorded change or that the AI filled before, never re-adds a
    value a person removed, never uses a team member's details, never takes an email or phone
    another lead already has, and leaves out what the AI itself was unsure of. Returns
    ({field: (old, new)}, outcome) and appends what was not added, and why, to `remarks`.
    """
    sync, outcome = _plan_fields(lead, conversation, remarks, skip_fields)
    if sync is None:
        if outcome == 'none in the analysis':
            _record_fills(conversation, lead, [])
        return {}, outcome

    extras = {field: (getattr(lead, field, None) or [], new) for field, new in sync.extras.items()}
    writes = {field: new for field, (_, new) in {**sync.filled, **sync.side, **extras}.items()}
    if writes:
        # A queryset update sends no post_save, so no CRM push fires for AI-filled values;
        # they reach a CRM with the next manual push or the next edit to a CRM field.
        Lead.objects.filter(id=lead.id).update(**writes, updated_at=timezone.now())
        for field, new in writes.items():
            setattr(lead, field, new)
    _record_fills(conversation, lead, sync.rows)
    if sync.skipped:
        remarks.append('Not added: ' + ', '.join(sync.skipped) + '.')
    remarks.extend(sync.conflicts)
    changes = {
        field: (_as_json(old), _as_json(new)) for field, (old, new) in {**sync.filled, **sync.side, **extras}.items()
    }
    done = []
    if sync.filled:
        done.append('filled: ' + ', '.join(sync.filled))
    if sync.extras:
        done.append('added: ' + ', '.join(sync.extras))
    return changes, '; '.join(done) or 'nothing filled'


# --- before a person links or creates the lead ------------------------------------------------

def heard_values(conversation):
    """
    {field: cleaned value} of what the visitor clearly said about themselves, by the same rules
    the sync fills with (speaker, confidence, cleaning, team details); company_size follows a
    stated headcount, and the emails / phones said after the main one are additional_emails /
    additional_phones entries. {} when none may be used.
    """
    offered = _offered_fields(conversation)
    if not offered or _blocked(conversation, offered, conversation.workspace_id):
        return {}
    visitor, ctx = _visitor_and_ctx(conversation)
    voice_note = _is_voice_note(conversation)
    values = {}
    for field, entry in offered.items():
        value, reason = _usable_value(field, entry, visitor, voice_note, ctx)
        if not reason:
            values[field] = value
    if values.get('employee_count'):
        values['company_size'] = company_size_for(values['employee_count'])
    for field, entries in _more_offered(conversation).items():
        seen = {_FieldSync._key(field, values.get(field))}
        items = []
        for entry in entries:
            value, reason = _usable_value(field, entry, visitor, voice_note, ctx)
            if reason or _FieldSync._key(field, value) in seen:
                continue
            seen.add(_FieldSync._key(field, value))
            items.append({'value': value, 'label': 'other'} if field == 'email'
                         else {'value': value, 'type': 'unknown', 'label': ''})
        if items:
            values[EXTRA_LISTS[field]] = items
    return values


PREVIEW_ACTIONS = {
    ConversationLeadFill.Outcome.FILLED: 'fill',
    ConversationLeadFill.Outcome.ADDED: 'add',
    ConversationLeadFill.Outcome.CONFLICT: 'keep',
    ConversationLeadFill.Outcome.SKIPPED: 'skip',
}


def preview_lead_fields(conversation, lead):
    """
    What linking `conversation` to `lead` would do with each field, without writing anything,
    for the "add to an existing lead" screen. Per field: the lead's value, what the AI heard,
    and the action - fill (empty, will be filled), add (a different email / phone goes to the
    extras, new interests join the list), keep (a different value was heard; the lead's stays),
    skip (heard but not used, with the reason), unchanged (the lead has it), missing (the lead
    lacks it and nobody said it).
    """
    remarks = []
    offered = _offered_fields(conversation)
    sync, outcome = _plan_fields(lead, conversation, remarks)
    rows = {row['field']: row for row in sync.rows} if sync else {}
    blocked = _blocked(conversation, offered, lead.workspace_id) if offered and sync is None else None

    fields = []
    for field in PREVIEW_FIELDS:
        current = _current(lead, field)
        row = rows.get(field)
        heard = row['value'] if row else _as_json((offered.get(field) or {}).get('value'))
        action, reason = None, ''
        if row:
            action, reason = PREVIEW_ACTIONS[row['outcome']], row['reason']
        elif field in offered and blocked:
            action, reason = 'skip', blocked[0]
        elif field in offered and _is_empty(current):
            action, reason = 'skip', "not known to be this lead's" if field == 'last_name' else ''
        else:
            action = 'missing' if _is_empty(current) else 'unchanged'
        if action in ('missing', 'unchanged') and field not in offered:
            heard = None
        fields.append({
            'field': field,
            'label': FIELD_LABELS.get(field, 'first name'),
            'lead_value': _as_json(current) if not _is_empty(current) else None,
            'heard': heard,
            'action': action,
            'reason': reason,
        })
    return {
        'lead': {
            'id': str(lead.id),
            'name': lead.display_name or f'{lead.first_name} {lead.last_name}'.strip(),
            'company': lead.company or '',
            'additional_emails': lead.additional_emails or [],
            'additional_phones': lead.additional_phones or [],
        },
        'fields': fields,
        'remarks': remarks,
    }


# --- activity ---------------------------------------------------------------------------------

def _activity_details(conversation, changes, remarks):
    summary = _summary_lines(conversation.analysis)
    short_id = str(conversation.id)[:8]
    voice_note = _is_voice_note(conversation)
    if voice_note:
        parts = [f'Recorded a voice note (note {short_id}). AI summary: {summary[0]}']
    else:
        parts = [f'Recorded a booth conversation (conv {short_id}). AI summary: {summary[0]}']
    level = changes.get(INTEREST_FIELD)
    if level:
        parts.append(f'AI set interest level to {str(level.get("new") or "").capitalize()}.')
    added = [label for field, label in FIELD_LABELS.items() if field in changes]
    if added:
        if voice_note:
            parts.append(f'AI added from voice note: {", ".join(added)}.')
        else:
            said_by = ((conversation.analysis or {}).get('contact_details') or {}).get('said_by')
            parts.append(f'AI added from conversation: {", ".join(added)}' + (f' (said by {said_by}).' if said_by else '.'))
        if 'email' in changes or 'additional_emails' in changes:
            parts.append('Check this email: it was taken from speech.')
    parts.extend(remarks)
    return ' '.join(parts)


def _sync_activity(conversation, lead, new_changes, remarks):
    activity = None
    if conversation.lead_activity_id:
        activity = LeadActivity.objects.filter(id=conversation.lead_activity_id, lead=lead).first()

    changes = dict(activity.changes or {}) if activity else {}
    for field, (old, new) in new_changes.items():
        earlier = changes.get(field) or {}
        # Keep the value from before the AI first touched the field.
        changes[field] = {'old': earlier.get('old') if earlier else old, 'new': new}
    details = _activity_details(conversation, changes, remarks)

    if activity is None:
        activity = LeadActivity.objects.create(
            lead=lead,
            user=conversation.created_by,
            action=ACTIVITY_ACTION,
            details=details,
            changes=changes,
        )
        conversation.lead_activity_id = activity.id
    elif activity.details != details or activity.changes != changes:
        activity.details = details
        activity.changes = changes
        activity.save(update_fields=['details', 'changes'])
