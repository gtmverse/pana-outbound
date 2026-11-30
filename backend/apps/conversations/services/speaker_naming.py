"""
Real names for "Person 1 / Person 2" in a finished conversation's transcript, from the analysis's
speaker_names, only when clearly known. Runs after the final pass and again when a lead is
linked later. Never touches a label a person renamed (speaker_meta source "person"); the live
preview (live_segments) keeps Person N.

A name counts only when the speaker says it about themselves: the model's evidence must be in
that speaker's own lines and contain the name. The visitor takes the linked lead's full name
when exactly one visitor was identified (unless they said a different first name); the one staff
speaker, when nothing else names them, is the recorder. Names stay plain: the page adds "(you)".
"""
import logging
import re

from django.db import transaction

from apps.conversations.models import Conversation

logger = logging.getLogger(__name__)

MIN_CONFIDENCE = 0.8
SOURCE_AI, SOURCE_PERSON = 'ai', 'person'


def _plain(text):
    """Lower case, punctuation (but apostrophes) as spaces, single spaces: "I'm Arun," -> "i'm arun"."""
    return ' '.join(re.sub(r"[^\w'’\s]", ' ', str(text or '').casefold()).split())


def _first_word(name):
    words = _plain(name).split(' ')
    return words[0] if words and words[0] else ''


def person_name(user):
    if not user:
        return ''
    name = (getattr(user, 'name', '') or '').strip()
    if not name and hasattr(user, 'get_full_name'):
        name = (user.get_full_name() or '').strip()
    return name


def lead_name(lead):
    if not lead:
        return ''
    return (lead.display_name or f'{lead.first_name or ""} {lead.last_name or ""}').strip()


def _own_lines(conversation):
    lines = {}
    for label, text in conversation.segments.values_list('speaker_label', 'text'):
        if label and text:
            lines[label] = f'{lines.get(label, "")} {_plain(text)}'.strip()
    return lines


def _spoken_name(entry, own_text):
    """The name the speaker says about themselves, when the evidence is in their own lines and names them."""
    name, evidence = entry.get('name'), _plain(entry.get('evidence'))
    if not name or not evidence or f' {evidence} ' not in f' {own_text} ':
        return None
    return name if _first_word(name) and _first_word(name) in evidence.split(' ') else None


def proposed_names(conversation):
    """{label: {"name", "role", "recorder"}} for every label the AI may name now (person-renamed ones excluded)."""
    if conversation.mode == Conversation.Mode.NOTE:
        return {}
    suggested = (conversation.analysis or {}).get('speaker_names') or {}
    meta = conversation.speaker_meta or {}
    own = _own_lines(conversation)
    labels = [label for label in (conversation.speaker_names or {}) if (meta.get(label) or {}).get('source') != SOURCE_PERSON]

    sure = {}
    for label in labels:
        entry = suggested.get(label) or {}
        confidence = entry.get('confidence')
        if confidence is not None and confidence >= MIN_CONFIDENCE:
            sure[label] = {'role': entry.get('role'), 'spoken': _spoken_name(entry, own.get(label, ''))}
    # Roles count over every label the AI was sure of, renamed ones too: "exactly one visitor" means one.
    all_roles = [
        (suggested.get(label) or {}).get('role') for label in (conversation.speaker_names or {})
        if ((suggested.get(label) or {}).get('confidence') or 0) >= MIN_CONFIDENCE
    ]
    visitors, staff = all_roles.count('visitor'), all_roles.count('staff')
    recorder = person_name(conversation.created_by)
    lead = lead_name(conversation.lead) if conversation.lead_id else ''

    proposals = {}
    for label, known in sure.items():
        role, spoken, is_recorder, name = known['role'], known['spoken'], False, None
        if role == 'visitor' and lead and visitors == 1:
            name = spoken if spoken and _first_word(spoken) != _first_word(lead) else lead
        elif role == 'staff' and recorder and (
            (spoken and _first_word(spoken) == _first_word(recorder)) or (not spoken and staff == 1)
        ):
            name, is_recorder = recorder, True
        else:
            name = spoken
        if name:
            proposals[label] = {'name': name, 'role': role, 'recorder': is_recorder}
    return proposals


def _without_clashes(proposals, conversation):
    """Drop every proposal whose name another speaker would also have (keeps Person N for both)."""
    meta = conversation.speaker_meta or {}
    taken = [_plain(name) for label, name in (conversation.speaker_names or {}).items()
             if (meta.get(label) or {}).get('source') == SOURCE_PERSON]
    wanted = [_plain(proposal['name']) for proposal in proposals.values()]
    return {
        label: proposal for label, proposal in proposals.items()
        if wanted.count(_plain(proposal['name'])) == 1 and _plain(proposal['name']) not in taken
    }


def rename_speakers(conversation, new_names):
    """
    Put {label: name} on the conversation: speaker_names, every segment of the label, and the
    analysis's said_by values (so lead sync's "said by the visitor" check and its activity text
    follow). Returns {old name: new name}. The caller saves speaker_names / speaker_meta / analysis.
    """
    current = dict(conversation.speaker_names or {})
    renamed = {current[label]: name for label, name in new_names.items() if label in current and current[label] != name}
    for label, name in new_names.items():
        if label in current and current[label] != name:
            conversation.segments.filter(speaker_label=label).update(speaker=name)
            current[label] = name
    conversation.speaker_names = current
    if renamed:
        analysis = dict(conversation.analysis or {})
        contact = dict(analysis.get('contact_details') or {})
        if contact.get('said_by') in renamed:
            contact['said_by'] = renamed[contact['said_by']]
            analysis['contact_details'] = contact
        def rename(entry):
            entry = dict(entry)
            if entry.get('said_by') in renamed:
                entry['said_by'] = renamed[entry['said_by']]
            return entry

        fields = {}
        for field, value in (analysis.get('lead_fields') or {}).items():
            # email, phone and tags hold a list of entries (analysis.LIST_KEYS).
            fields[field] = [rename(entry) for entry in value] if isinstance(value, list) else rename(value)
        if 'lead_fields' in analysis:
            analysis['lead_fields'] = fields
        conversation.analysis = analysis
    return renamed


def apply_ai_names(conversation):
    """
    Name the speakers the AI clearly knows, on a conversation locked by the caller. An AI-named
    label whose name no longer holds goes back to the name the final pass gave it. Returns
    {old name: new name}.
    """
    meta = {label: dict(value) for label, value in (conversation.speaker_meta or {}).items()}
    proposals = _without_clashes(proposed_names(conversation), conversation)
    new_names = {}
    for label, name in (conversation.speaker_names or {}).items():
        entry = meta.get(label) or {}
        if entry.get('source') == SOURCE_PERSON:
            continue
        default = entry.get('default') or name
        proposal = proposals.get(label)
        if proposal:
            new_names[label] = proposal['name']
            meta[label] = {'source': SOURCE_AI, 'role': proposal['role'], 'recorder': proposal['recorder'],
                           'default': default}
        elif entry.get('source') == SOURCE_AI:
            new_names[label] = default  # no longer clear: back to Person N
            meta.pop(label, None)
    renamed = rename_speakers(conversation, new_names)
    conversation.speaker_meta = meta
    return renamed


def name_speakers(conversation_id):
    """apply_ai_names under the conversation's row lock, saved. Never raises: naming is a nicety."""
    try:
        with transaction.atomic():
            conversation = Conversation.objects.select_for_update(of=('self',)).select_related(
                'created_by', 'lead',
            ).get(id=conversation_id)
            renamed = apply_ai_names(conversation)
            conversation.save(update_fields=['speaker_names', 'speaker_meta', 'analysis', 'updated_at'])
    except Exception:
        logger.exception('Conversation %s: naming the speakers failed', conversation_id)
        return {}
    if renamed:
        logger.info('Conversation %s: speakers named %s', conversation_id, renamed)
    return renamed
