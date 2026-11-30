"""AI analysis of a finished conversation, built on common.llm_json.llm_json_chat."""
from apps.conversations.services.recording_time import calendar_line, parse_date, parse_time, prompt_line
from apps.leads.models import Lead
from apps.leads.qualification_choices import (
    DEAL_BUDGET_CHOICES,
    DECISION_ROLE_CHOICES,
    INTERESTED_IN_CHOICES,
    PURCHASE_TIMELINE_CHOICES,
)
from common.llm_json import llm_json_chat

MAX_TRANSCRIPT_CHARS = 60000
TITLE_MAX_CHARS = 60
# When the model finds nothing to summarise (a few words, a greeting). Flagged so it never reaches a lead.
NOTHING_TO_SUMMARISE = 'Nothing to summarise: the recording has too little clear speech.'
EMPTY_TITLES = {False: 'Short conversation', True: 'Short voice note'}
INTEREST_LEVELS = ('hot', 'warm', 'cold')
CONTACT_FIELDS = ('name', 'company', 'phone', 'email', 'role', 'said_by')
# The lead's fixed "interested in" options; lead_sync writes them only to an empty list.
INTERESTED_IN_OPTIONS = tuple(value for value, _ in INTERESTED_IN_CHOICES)
# "unknown", "no_action", "champion" and "none" are not facts someone states, so the AI never picks them.
NOT_STATED = {'unknown', 'no_action', 'champion', 'none'}


def _options(choices):
    return tuple(value for value, _ in choices if value not in NOT_STATED)


# Lead fields with a fixed set of values: the AI must use one of them or null.
CHOICE_OPTIONS = {
    'decision_role': _options(DECISION_ROLE_CHOICES),
    'purchase_timeline': _options(PURCHASE_TIMELINE_CHOICES),
    'deal_budget_range': _options(DEAL_BUDGET_CHOICES),
    'meeting_intent': _options(Lead._meta.get_field('meeting_intent').choices),
    'customer_type': _options(Lead._meta.get_field('customer_type').choices),
    'next_action': _options(Lead._meta.get_field('next_action').choices),
    'preferred_contact_method': _options(Lead._meta.get_field('preferred_contact_method').choices),
    'follow_up_reminder': _options(Lead._meta.get_field('follow_up_reminder').choices),
}
# Keys whose value is a list of entries, one per address / number / tag said (the first is the primary).
LIST_KEYS = ('email', 'phone', 'tags')
# The Lead fields the analysis may offer, keyed by the Lead field name, with what to put in them.
LEAD_FIELD_HINTS = {
    'first_name': "the visitor's first name",
    'last_name': "the visitor's last name (surname)",
    'company': 'the company they work for',
    'job_title': 'their job title',
    'email': 'LIST: every email address the visitor gave as their own (work, personal, another one "also '
             'reach me at"), one entry each, the main one first',
    'phone': 'LIST: every phone number the visitor gave as their own (mobile, office, another number), one '
             'entry each, the main one first',
    'whatsapp_phone': 'their WhatsApp number, only when they say it is their WhatsApp',
    'website': "their company's website",
    'city': 'the city they are based in',
    'state': 'the state or region they are based in',
    'country': 'the country they are based in',
    'industry': 'the industry their company is in',
    'department': 'the department they work in',
    'employee_count': 'how many people work at their company, a whole number, only when they state the '
                      "company's headcount - never the size of their team",
    'interested_in': 'what they showed interest in: "value" is a list of options, using only: '
                     + ', '.join(INTERESTED_IN_OPTIONS),
    'decision_role': 'their role in the buying decision, as they describe it, one of: '
                     + ', '.join(CHOICE_OPTIONS['decision_role']),
    'purchase_timeline': 'when they plan to buy, one of: ' + ', '.join(CHOICE_OPTIONS['purchase_timeline']),
    'deal_budget_range': 'their budget, only for an amount said in US dollars, one of: '
                         + ', '.join(CHOICE_OPTIONS['deal_budget_range']) + '; any other currency is null here',
    'meeting_intent': 'whether they agreed to a meeting or demo: yes or no',
    'customer_type': 'one of: ' + ', '.join(CHOICE_OPTIONS['customer_type'])
                     + ', only when they say they already buy from or partner with the exhibitor (or do not yet)',
    'next_action': 'the follow-up they asked for, one of: ' + ', '.join(CHOICE_OPTIONS['next_action'])
                   + '; "proposal" when they ask for a proposal or quote (even one sent by email), '
                   '"schedule_demo" when they ask to book a demo',
    'next_follow_up_date': 'the day agreed for the next contact with the visitor - a follow-up call, visit or the '
                           'demo or meeting they agreed to - "YYYY-MM-DD", or "YYYY-MM-DD HH:MM" when a time was '
                           'said. A day the staff proposes counts once the visitor agrees to it; "said_by" is then '
                           'the visitor',
    'tech_stack': 'the tool or product they use today for what was discussed',
    'linkedin_url': 'their LinkedIn profile URL or handle, only when they say it',
    'preferred_contact_method': 'how they asked to be contacted, one of: '
                                + ', '.join(CHOICE_OPTIONS['preferred_contact_method']),
    'detailed_next_action': 'one line on the follow-up that was agreed, in their words',
    'follow_up_reminder': 'only when someone asks for a reminder before the follow-up, one of: '
                          + ', '.join(CHOICE_OPTIONS['follow_up_reminder']),
    'consent_given': 'true only when the visitor clearly agrees to be contacted or to share their details; '
                     'otherwise leave it out',
    'tags': 'LIST: only the tags from the "Workspace tags" line that clearly fit this visitor (never all of '
            'them), each an object like the others with "value" the tag exactly as written there; leave it out '
            'when that line is missing or nothing fits',
}
LEAD_FIELD_KEYS = tuple(LEAD_FIELD_HINTS)
TAG_TITLES_IN_PROMPT = 100
FIELD_VALUE_CHARS = 300
DEMO_MIN_MINUTES, DEMO_MAX_MINUTES = 5, 480
SPEAKER_NAME_CHARS = 64  # ConversationSegment.speaker max_length
SPEAKER_ROLES = ('staff', 'visitor')

_LEAD_FIELDS_SPEC = '\n'.join(f'    "{key}": {hint}' for key, hint in LEAD_FIELD_HINTS.items())
_DATES_RULE = """Dates: the message may start with a "Recorded:" line giving the day, time and timezone of the
recording, and a "Calendar:" line listing the coming dates with their weekdays. Resolve said dates
("next Tuesday", "the 14th") by looking the day up in the Calendar line - never count days yourself.
Without the Recorded line, every date and time is null."""


def _extra_keys(who_said):
    """The lead_fields / demo / budget part of both prompts. who_said: how "said_by" is filled."""
    return f"""- "lead_fields": the VISITOR's own details, for filling their lead record. An object whose keys are
  only these, each a field clearly stated in the transcript:
{_LEAD_FIELDS_SPEC}
  Each value is an object {{"value": ..., "confidence": a number 0 to 1 for how sure you are it was
  said this way, "said_by": {who_said}}}; a key marked LIST is a list of such objects, one per
  address, number or tag. Leave a key out (or null) when it was not clearly said - never guess,
  never infer one field from another, never list an address or number that was not said, and never
  use the exhibitor's or a staff member's details.
- "demo": object about a demo or meeting the visitor agreed to: "requested" (true only when one was
  agreed or asked for), "date" ("YYYY-MM-DD" or null), "time" ("HH:MM", 24-hour, or null when no time
  was said), "duration_minutes" (number or null), "attendees" (list of who else should join, as said),
  "notes" (one line on what they want to see, or ""), "said_as" (the words used for the date and time,
  or ""), "confidence" (0 to 1, how sure you are of the date and time)
- "budget_as_said": the budget exactly as said, with its currency (e.g. "5 lakh rupees"), or null

{_DATES_RULE}"""


SYSTEM_PROMPT = f"""You analyse the transcript of a conversation recorded at an event booth between the
exhibitor's staff and one or more visitors.
Speaker labels such as "Person 1", "Person 2"... are anonymous speaker identifiers assigned by the
transcription system in the order voices were first heard, and may occasionally be wrong. Speaker
number or order does not indicate role: do not assume that Person 1 is the exhibitor, staff member
or salesperson, and do not assume that Person 2 is the visitor. Only identify a speaker's role when
the transcript itself gives evidence for it (for example, who welcomes people to "our booth" or
presents "our product", and who asks about it or says which company they are from).
The transcript may mix Tamil and English; always write your analysis in English.

Return only a JSON object with exactly these keys:
- "title": a short headline for the conversation, at most 60 characters, naming the visitor or
  their company and the main outcome when the transcript says them (e.g. "Demo with Arun next
  Tuesday", "Acme wants bulk badge pricing")
- "summary": 3 to 5 short lines in one string, separated by newlines, about what was discussed:
  what the exhibitor presented, what the visitor asked or said, and any outcome. Always write it
  when the transcript has any real exchange, even if the visitor never gives their name, company
  or needs and even if most of it is the exhibitor's pitch. Return "" only when there is no real
  content at all (just a greeting, a few stray words or noise).
- "key_points": list of strings
- "action_items": list of follow-ups the exhibitor should do, as strings
- "contact_details": only what the VISITOR said about themselves - never the exhibitor's or a
  staff member's own name, company, email or phone. Decide which speaker is the visitor from what
  is said, never from the speaker number. If the transcript does not show which speaker is the
  visitor, return null for every field rather than guess. Object with "name", "company", "phone",
  "email", "role" (job title), each a string or null, and "said_by": the visitor's speaker name
  exactly as it appears before the colon in the transcript, or null if that is unclear. Write an
  email as an address when the spoken form is clear (e.g. "rahul at acme dot com" ->
  "rahul@acme.com"), otherwise as spoken.
- "interest_level": object with "level" ("hot", "warm" or "cold") and "reason" (one line)
- "products_or_topics": list of products or topics discussed, as strings
- "speaker_names": who each speaker is. An object keyed by the speaker name exactly as it appears before
  the colon, each {{"name": the name that speaker says is their OWN ("I'm Arun", "this is Priya"), or null,
  "role": "staff" or "visitor" or null, "evidence": the exact words from that speaker's own lines that
  show the name (or, without a name, the role), "confidence": 0 to 1}}. Never a name someone else calls
  them, never a name taken from the recorder or lead lines below, never a guess: null instead. Leave
  out a speaker you know nothing about.
{_extra_keys('the speaker name exactly as it appears before the colon, or null if unclear')}

The message may name the recorder (the staff member who recorded) and a linked lead (which may be
wrong); they help you tell staff from visitors, but only a name a speaker says themselves goes in
"speaker_names".

Only use facts stated in the transcript. Use null or an empty list when something was not mentioned."""

NOTE_SYSTEM_PROMPT = f"""You analyse a short voice note an exhibitor's staff member recorded about a lead (a visitor
they met at their event booth). It is usually the staff member describing the visitor in their own
words, but it may also catch part of a talk with the visitor or other voices nearby. The note may
mix Tamil and English; always write your analysis in English.

Return only a JSON object with exactly these keys:
- "title": a short headline for the note, at most 60 characters, naming the visitor or their
  company and what they want when the note says them (e.g. "Arun from Acme wants a demo")
- "summary": 2 to 4 short lines in one string, separated by newlines, about the visitor and what
  they want; when the note says little about the visitor, summarise what was said instead. Always
  write it when the note has any real content. Return "" only when there is none at all (just a
  greeting, a few stray words or noise).
- "key_points": list of strings
- "action_items": list of follow-ups the staff member mentioned or that clearly follow, as strings
- "contact_details": the VISITOR's details as the staff member gave them - never the staff member's
  own or their colleagues' name, company, email or phone. Object with "name", "company", "phone",
  "email", "role" (job title), each a string or null, and "said_by": always null. Write an email as
  an address when the spoken form is clear (e.g. "rahul at acme dot com" -> "rahul@acme.com"),
  otherwise as spoken.
- "interest_level": object with "level" ("hot", "warm" or "cold") and "reason" (one line), judged
  from how the staff member describes the visitor
- "products_or_topics": list of products or topics mentioned, as strings
{_extra_keys('always null')}

Only use facts stated in the note. Use null or an empty list when something was not mentioned."""


def transcript_text(segments, note=False):
    """A note has one voice and no speaker labels, so it is sent as plain text."""
    if note:
        lines = [s.text for s in segments if s.text]
    else:
        lines = [f'{s.speaker or "Unknown"}: {s.text}' for s in segments if s.text]
    return '\n'.join(lines)[:MAX_TRANSCRIPT_CHARS]


def _strings(value):
    if not isinstance(value, list):
        return []
    return [str(item).strip() for item in value if str(item).strip()]


def _confidence(value):
    """0..1, or None when the model gave none (older analyses had none)."""
    if isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return min(max(number, 0.0), 1.0)


def _field_value(key, value):
    """A lead field's value in its stored shape, or None. Text stays as said: lead_sync cleans it."""
    if key == 'interested_in':
        return _interested_in(value) or None
    if key == 'consent_given':
        return True if value is True or str(value).strip().lower() == 'true' else None
    if isinstance(value, (dict, list, bool)) or value is None:
        return None
    if isinstance(value, (int, float)):
        return value
    text = ' '.join(str(value).split())[:FIELD_VALUE_CHARS]
    if key in CHOICE_OPTIONS:
        text = text.lower()
        return text if text in CHOICE_OPTIONS[key] else None
    return text or None


def _entry(key, entry):
    """{"value", "confidence", "said_by"}, or None when the value is unusable."""
    if entry is None:
        return None
    if not isinstance(entry, dict):
        # The model sometimes answers with the bare value instead of the object: still the visitor's
        # own detail (lead_fields holds nothing else). analyse_segments credits it to the visitor.
        value = _field_value(key, entry)
        return None if value is None else {'value': value, 'confidence': None, 'said_by': None, 'bare': True}
    raw = entry.get('value')
    if raw is None:
        raw = entry.get('LIST')  # the model sometimes names the key after the hint's "LIST:" marker
    value = _field_value(key, raw)
    if value is None:
        return None
    said_by = str(entry.get('said_by') or '').strip() or None
    return {'value': value, 'confidence': _confidence(entry.get('confidence')), 'said_by': said_by}


def _entries(key, raw, tag_titles):
    """A LIST key's entries, each value once (ignoring case); tags only as one of tag_titles."""
    titles = {title.casefold(): title for title in tag_titles or ()}
    entries, seen = [], set()
    for item in raw if isinstance(raw, list) else [raw]:
        entry = _entry(key, item)
        if entry is None:
            continue
        entry['value'] = str(entry['value'])  # a number said as digits is still text here
        if entry['value'].casefold() in seen:
            continue
        if key == 'tags':
            if entry['value'].casefold() not in titles:
                continue  # never a tag the workspace doesn't have
            entry['value'] = titles[entry['value'].casefold()]
        seen.add(entry['value'].casefold())
        entries.append(entry)
    if key == 'tags' and len(titles) > 2 and len(entries) == len(titles):
        return []  # every workspace tag is the model copying the line, not tags that fit
    return entries


def _lead_fields(raw, tag_titles=()):
    """
    {key: {"value", "confidence", "said_by"}} for the known keys the model actually filled; a
    LIST_KEYS key holds a list of them.
    """
    raw = raw if isinstance(raw, dict) else {}
    fields = {}
    for key in LEAD_FIELD_KEYS:
        if key in LIST_KEYS:
            entries = _entries(key, raw.get(key), tag_titles)
            if entries:
                fields[key] = entries
            continue
        entry = _entry(key, raw.get(key))
        if entry is not None:
            fields[key] = entry
    return fields


def field_entries(lead_fields, key):
    """
    A stored field as a list of entries: a LIST_KEYS list as it is, an analysis from before they
    were lists (one entry), or [] when absent.
    """
    value = (lead_fields or {}).get(key)
    if isinstance(value, list):
        return [entry for entry in value if isinstance(entry, dict)]
    return [value] if isinstance(value, dict) else []


def _demo(raw):
    raw = raw if isinstance(raw, dict) else {}
    try:
        minutes = int(raw.get('duration_minutes'))
    except (TypeError, ValueError):
        minutes = None
    if isinstance(raw.get('duration_minutes'), bool) or not (minutes and DEMO_MIN_MINUTES <= minutes <= DEMO_MAX_MINUTES):
        minutes = None
    date_text, time_text = str(raw.get('date') or '').strip(), str(raw.get('time') or '').strip()
    return {
        'requested': raw.get('requested') is True,
        'date': date_text if parse_date(date_text) else None,
        'time': time_text if parse_time(time_text) else None,
        'duration_minutes': minutes,
        'attendees': _strings(raw.get('attendees')),
        'notes': ' '.join(str(raw.get('notes') or '').split())[:FIELD_VALUE_CHARS],
        'said_as': ' '.join(str(raw.get('said_as') or '').split())[:FIELD_VALUE_CHARS],
        'confidence': _confidence(raw.get('confidence')),
    }


def _speaker_names(raw):
    """{speaker as written: {"name", "role", "evidence", "confidence"}}; only well-formed entries."""
    raw = raw if isinstance(raw, dict) else {}
    speakers = {}
    for speaker, entry in raw.items():
        if not isinstance(entry, dict):
            continue
        name = ' '.join(str(entry.get('name') or '').split())
        role = str(entry.get('role') or '').strip().lower()
        speakers[str(speaker)] = {
            'name': name if 0 < len(name) <= SPEAKER_NAME_CHARS else None,
            'role': role if role in SPEAKER_ROLES else None,
            'evidence': ' '.join(str(entry.get('evidence') or '').split())[:FIELD_VALUE_CHARS],
            'confidence': _confidence(entry.get('confidence')),
        }
    return speakers


def normalise_analysis(raw, tag_titles=()):
    """Force the model's reply into the stored shape, whatever it returned. tag_titles: the workspace's tags."""
    raw = raw if isinstance(raw, dict) else {}
    contact = raw.get('contact_details') if isinstance(raw.get('contact_details'), dict) else {}
    interest = raw.get('interest_level') if isinstance(raw.get('interest_level'), dict) else {}
    level = str(interest.get('level') or '').strip().lower()
    lead_fields = _lead_fields(raw.get('lead_fields'), tag_titles)
    budget = ' '.join(str(raw.get('budget_as_said') or '').split())[:FIELD_VALUE_CHARS]
    suggested = _interested_in(raw.get('suggested_interested_in'))
    if not suggested and 'interested_in' in lead_fields:
        suggested = list(lead_fields['interested_in']['value'])  # what the summary page shows as interests
    return {
        'title': short_title(raw.get('title')),
        'summary': str(raw.get('summary') or '').strip(),
        'key_points': _strings(raw.get('key_points')),
        'action_items': _strings(raw.get('action_items')),
        'contact_details': {
            field: (str(contact[field]).strip() or None) if contact.get(field) else None
            for field in CONTACT_FIELDS
        },
        'interest_level': {
            'level': level if level in INTEREST_LEVELS else None,
            'reason': str(interest.get('reason') or '').strip(),
        },
        'products_or_topics': _strings(raw.get('products_or_topics')),
        'suggested_interested_in': suggested,
        'lead_fields': lead_fields,
        'demo': _demo(raw.get('demo')),
        'budget_as_said': budget or None,
        'speaker_names': _speaker_names(raw.get('speaker_names')),
    }


def short_title(value):
    """One line of at most TITLE_MAX_CHARS, cut at a word boundary; '' when the model gave none."""
    title = ' '.join(str(value or '').split()).strip(' "\'')
    if len(title) <= TITLE_MAX_CHARS:
        return title
    head = title[:TITLE_MAX_CHARS + 1]
    cut = head.rsplit(' ', 1)[0] if ' ' in head else ''
    if len(cut) < TITLE_MAX_CHARS // 2:
        cut = title[:TITLE_MAX_CHARS]  # no word boundary late enough: a hard cut
    return cut.rstrip(' ,.;:-')


def _interested_in(value):
    """Known options only, lower-cased, first mention wins."""
    picked = []
    for item in _strings(value):
        option = item.lower()
        if option in INTERESTED_IN_OPTIONS and option not in picked:
            picked.append(option)
    return picked


def transcript_speakers(segments):
    """The speaker names that actually appear in the transcript sent to the model."""
    return {s.speaker for s in segments if s.text and s.speaker}


def known_speaker(said_by, speakers):
    """
    said_by as one of `speakers` (ignoring case and surrounding spaces), or None. The model may
    name a speaker that isn't in the transcript ("Me", "Person 3", "Staff"); that is never
    replaced by a guess, only dropped.
    """
    wanted = str(said_by or '').strip().casefold()
    return next((name for name in speakers if name.strip().casefold() == wanted), None) if wanted else None


def _people_lines(recorder_name, lead_name):
    lines = [f'Recorder (the staff member who recorded this): {recorder_name}'] if recorder_name else []
    if lead_name:
        lines.append(f'Linked lead (may be wrong): {lead_name}')
    return ''.join(f'{line}\n' for line in lines)


def speakers_by_label(suggested, segments):
    """
    The model's speaker_names, re-keyed from the name in the transcript to the speaker label
    ("Person 2" -> "2"), so they still apply after a rename. Speakers not in the transcript are dropped.
    """
    labels = {}
    for segment in segments:
        if segment.text and segment.speaker and getattr(segment, 'speaker_label', ''):
            labels.setdefault(segment.speaker, segment.speaker_label)
    keyed = {}
    for speaker, entry in suggested.items():
        name = known_speaker(speaker, labels)
        if name:
            keyed[labels[name]] = entry
    return keyed


def _tags_line(tag_titles):
    titles = [title for title in tag_titles or () if title][:TAG_TITLES_IN_PROMPT]
    return f'Workspace tags: {", ".join(titles)}\n' if titles else ''


def analyse_segments(segments, note=False, recorded=None, recorder_name='', lead_name='', tag_titles=()):
    """
    note=True for a staff member's voice note about a lead (NOTE_SYSTEM_PROMPT). recorded: when it
    was recorded, in the recorder's timezone (recording_time.recorded_local); without it the
    model is told nothing about dates, so it returns none. recorder_name / lead_name help a
    conversation's model tell staff from visitors (speaker_names). tag_titles: the workspace's
    tags, the only ones the model may suggest.
    """
    text = transcript_text(segments, note=note)
    if not text:
        raise ValueError('The transcript is empty.')
    tag_titles = list(tag_titles or ())[:TAG_TITLES_IN_PROMPT]
    when = f'{prompt_line(recorded)}\n{calendar_line(recorded)}\n' if recorded else ''
    tags = _tags_line(tag_titles)
    if note:
        reply = llm_json_chat(system=NOTE_SYSTEM_PROMPT, user=f'{when}{tags}Voice note:\n{text}')
        result = normalise_analysis(reply, tag_titles)
        result['speaker_names'] = {}  # one unnamed voice
    else:
        people = _people_lines(recorder_name, lead_name)
        reply = llm_json_chat(system=SYSTEM_PROMPT, user=f'{when}{people}{tags}Transcript:\n{text}')
        result = normalise_analysis(reply, tag_titles)
        result['speaker_names'] = speakers_by_label(result['speaker_names'], segments)
    # A voice note has no speaker names, so every said_by ends up None, as its prompt asks.
    speakers = transcript_speakers(segments)
    contact = result['contact_details']
    contact['said_by'] = known_speaker(contact['said_by'], speakers)
    for key in result['lead_fields']:
        for entry in field_entries(result['lead_fields'], key):
            if entry.pop('bare', False):
                entry['said_by'] = contact['said_by']  # a bare value: the visitor's, as lead_fields asks
            else:
                entry['said_by'] = known_speaker(entry['said_by'], speakers)
    follow_up_from_demo(result)
    return fill_empty(result, note=note)


def follow_up_from_demo(result):
    """
    A demo or meeting agreed for a day is the next contact: when the model gave no follow-up date,
    the demo's day (and time) becomes it, credited to the visitor with the demo's confidence. Done
    here rather than asked of the model, which did it in some runs and not others.
    """
    demo = result.get('demo') or {}
    fields = result['lead_fields']
    if 'next_follow_up_date' in fields or not demo.get('requested') or not demo.get('date'):
        return
    value = f"{demo['date']} {demo['time']}" if demo.get('time') else demo['date']
    fields['next_follow_up_date'] = {
        'value': value,
        'confidence': demo.get('confidence'),
        'said_by': (result.get('contact_details') or {}).get('said_by'),
    }


def fill_empty(result, note=False):
    """
    No summary: a neutral title and NOTHING_TO_SUMMARISE instead of blanks, flagged
    "nothing_to_summarise" so lead_sync never writes it to a lead.
    """
    if result['summary']:
        return result
    return {**result, 'title': result['title'] or EMPTY_TITLES[bool(note)], 'summary': NOTHING_TO_SUMMARISE,
            'nothing_to_summarise': True}
