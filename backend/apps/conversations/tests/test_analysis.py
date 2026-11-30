"""The conversation analysis prompt makes no role assumption from speaker numbers; said_by must be a real speaker."""
from types import SimpleNamespace

import pytest

from apps.conversations.services import analysis, recording_time


def segments(*lines):
    return [SimpleNamespace(speaker=speaker, text=text) for speaker, text in lines]


@pytest.fixture
def llm(monkeypatch):
    """Captures what is sent to the model and returns `state['said_by']` as the visitor's speaker."""
    state = {'said_by': None, 'calls': []}

    def llm_json_chat(*, system, user):
        state['calls'].append({'system': system, 'user': user})
        return {
            'summary': 'John from ABC Corp visited.',
            'contact_details': {'name': 'John', 'company': 'ABC Corp', 'said_by': state['said_by']},
            'interest_level': {'level': 'warm', 'reason': 'Asked questions'},
        }

    monkeypatch.setattr(analysis, 'llm_json_chat', llm_json_chat)
    return state


@pytest.mark.parametrize('note, title', [(False, 'Short conversation'), (True, 'Short voice note')])
def test_no_summary_gets_a_neutral_title_and_text_flagged_as_empty(monkeypatch, note, title):
    monkeypatch.setattr(analysis, 'llm_json_chat', lambda **kwargs: {'summary': '  ', 'title': ''})

    result = analysis.analyse_segments(segments(('Person 1', 'Sir,')), note=note)

    assert result['title'] == title
    assert result['summary'] == analysis.NOTHING_TO_SUMMARISE
    assert result['nothing_to_summarise'] is True


def test_no_summary_keeps_the_models_own_title(monkeypatch):
    monkeypatch.setattr(analysis, 'llm_json_chat', lambda **kwargs: {'summary': '', 'title': 'Greeting only'})
    assert analysis.analyse_segments(segments(('Person 1', 'Hi')))['title'] == 'Greeting only'


def test_a_real_summary_is_not_flagged(llm):
    result = analysis.analyse_segments(segments(('Person 1', 'Hi, I am John from ABC Corp.')))
    assert result['summary'] == 'John from ABC Corp visited.'
    assert 'nothing_to_summarise' not in result


@pytest.mark.parametrize('raw, expected', [
    ('Demo with Arun next Tuesday', 'Demo with Arun next Tuesday'),
    ('  "Demo with\n Arun"  ', 'Demo with Arun'),  # one line, no quotes or extra spaces
    (None, ''),
    (42, '42'),
    # Too long: cut at the last whole word within 60 characters, without a trailing comma.
    ('Acme Expos wants bulk badge pricing for all events, lanyards, and a demo next week',
     'Acme Expos wants bulk badge pricing for all events'),
    ('x' * 75, 'x' * 60),  # no space to cut at: a hard cut
])
def test_titles_are_one_short_line(raw, expected):
    title = analysis.short_title(raw)
    assert title == expected
    assert len(title) <= analysis.TITLE_MAX_CHARS


def test_both_prompts_ask_for_a_title():
    assert '"title"' in analysis.SYSTEM_PROMPT and '"title"' in analysis.NOTE_SYSTEM_PROMPT


def test_the_prompt_has_no_me_and_no_role_by_speaker_number(llm):
    analysis.analyse_segments(segments(
        ('Person 1', 'Hello, welcome to the event.'),
        ('Person 2', "I'm John from ABC Corp."),
    ))

    [call] = llm['calls']
    assert call['user'] == "Transcript:\nPerson 1: Hello, welcome to the event.\nPerson 2: I'm John from ABC Corp."
    assert '"Me"' not in call['system'] and 'Me:' not in call['user']
    assert 'are visitors' not in call['system']
    assert 'do not assume that Person 1 is the exhibitor' in call['system']
    assert 'do not assume that Person 2 is the visitor' in call['system']
    assert 'never from the speaker number' in call['system']


def test_person_1_can_be_the_visitor(llm):
    """Nothing in our code treats the first speaker as staff: the model may name Person 1 as the visitor."""
    llm['said_by'] = 'Person 1'

    result = analysis.analyse_segments(segments(
        ('Person 1', "I'm John from ABC Corp."),
        ('Person 2', 'Welcome to our booth.'),
    ))

    assert result['contact_details']['said_by'] == 'Person 1'
    assert result['contact_details']['name'] == 'John'


TWO_SPEAKERS = segments(
    ('Person 1', 'Welcome to our booth.'),
    ('Person 2', "I'm John from ABC Corp."),
    ('Person 1', 'What brings you here?'),
)


def test_a_said_by_that_is_in_the_transcript_is_kept(llm):
    llm['said_by'] = 'Person 2'
    assert analysis.analyse_segments(TWO_SPEAKERS)['contact_details']['said_by'] == 'Person 2'


@pytest.mark.parametrize('said_by', ['Person 3', 'Me', 'Staff', 'Visitor', 'Unknown', ''])
def test_a_said_by_that_is_not_in_the_transcript_becomes_null(llm, said_by):
    """Dropped, never swapped for a guessed speaker; the other contact fields are left as the model gave them."""
    llm['said_by'] = said_by

    result = analysis.analyse_segments(TWO_SPEAKERS)

    assert result['contact_details']['said_by'] is None
    assert result['contact_details']['name'] == 'John'


def test_said_by_is_matched_ignoring_case_and_spaces_and_stored_as_the_transcript_name(llm):
    llm['said_by'] = ' person 2 '
    assert analysis.analyse_segments(TWO_SPEAKERS)['contact_details']['said_by'] == 'Person 2'


def test_the_allowed_speakers_come_from_the_transcript_not_a_fixed_list(llm):
    """Person 3 is valid here because Person 3 speaks; Person 1 is not, because Person 1 doesn't."""
    lines = segments(('Person 2', 'Welcome to our booth.'), ('Person 3', "I'm John from ABC Corp."))
    assert analysis.transcript_speakers(lines) == {'Person 2', 'Person 3'}

    llm['said_by'] = 'Person 3'
    assert analysis.analyse_segments(lines)['contact_details']['said_by'] == 'Person 3'
    llm['said_by'] = 'Person 1'
    assert analysis.analyse_segments(lines)['contact_details']['said_by'] is None


def test_lead_fields_keep_only_known_keys_allowed_values_and_real_speakers(monkeypatch):
    monkeypatch.setattr(analysis, 'llm_json_chat', lambda **kwargs: {
        'summary': 'Rahul wants pricing.',
        'lead_fields': {
            'industry': {'value': '  Events ', 'confidence': 1.4, 'said_by': ' person 2 '},
            'purchase_timeline': {'value': '1_3_MONTHS', 'confidence': 0.9, 'said_by': 'Person 2'},
            'deal_budget_range': {'value': 'unknown', 'confidence': 0.9, 'said_by': 'Person 2'},  # not a fact
            'customer_type': {'value': 'champion', 'confidence': 0.9, 'said_by': 'Person 2'},  # not stated
            'next_action': {'value': 'fax', 'confidence': 0.9, 'said_by': 'Person 2'},
            'interested_in': {'value': ['Pricing', 'gardening'], 'confidence': 'high', 'said_by': 'Person 3'},
            'employee_count': {'value': 40, 'said_by': 'Person 2'},
            'favourite_colour': {'value': 'blue', 'said_by': 'Person 2'},
            'company': 'Acme',  # a bare value: kept, credited to the visitor (none named here)
            'country': None,  # a bare null: nothing
            'city': {'value': None},
        },
    })

    fields = analysis.analyse_segments(TWO_SPEAKERS)['lead_fields']

    assert fields == {
        'industry': {'value': 'Events', 'confidence': 1.0, 'said_by': 'Person 2'},
        'purchase_timeline': {'value': '1_3_months', 'confidence': 0.9, 'said_by': 'Person 2'},
        'interested_in': {'value': ['pricing'], 'confidence': None, 'said_by': None},
        'employee_count': {'value': 40, 'confidence': None, 'said_by': 'Person 2'},
        'company': {'value': 'Acme', 'confidence': None, 'said_by': None},
    }


def test_bare_values_and_a_LIST_key_are_read_and_credited_to_the_visitor(monkeypatch):
    """gpt-4o-mini answers with plain values or {"LIST": [...]} in some runs: those are still the visitor's."""
    monkeypatch.setattr(analysis, 'llm_json_chat', lambda **kwargs: {
        'summary': 'Priya wants pricing.',
        'contact_details': {'name': 'Priya', 'said_by': 'Person 2'},
        'lead_fields': {
            'decision_role': 'decision_maker',
            'next_follow_up_date': '2026-11-16 15:00',
            'interested_in': {'LIST': ['pricing', 'integration'], 'confidence': 1, 'said_by': 'Person 2'},
            'phone': ['98765 43210', '044 2222 3333'],
            'tags': ['VIP'],
        },
    })

    fields = analysis.analyse_segments(TWO_SPEAKERS, tag_titles=['VIP', 'Urgent', 'Partner'])['lead_fields']

    assert fields['decision_role'] == {'value': 'decision_maker', 'confidence': None, 'said_by': 'Person 2'}
    assert fields['next_follow_up_date']['value'] == '2026-11-16 15:00'
    assert fields['interested_in']['value'] == ['pricing', 'integration']
    assert [entry['value'] for entry in fields['phone']] == ['98765 43210', '044 2222 3333']
    assert all(entry['said_by'] == 'Person 2' for entry in fields['phone'])
    assert [entry['value'] for entry in fields['tags']] == ['VIP']
    assert all('bare' not in entry for entry in [*fields['phone'], *fields['tags'], fields['decision_role']])


def test_every_workspace_tag_at_once_is_the_model_copying_the_line(monkeypatch):
    monkeypatch.setattr(analysis, 'llm_json_chat', lambda **kwargs: {
        'summary': 'x', 'lead_fields': {'tags': ['VIP', 'Urgent', 'Partner']},
    })

    assert 'tags' not in analysis.analyse_segments(TWO_SPEAKERS, tag_titles=['VIP', 'Urgent', 'Partner'])['lead_fields']


def test_the_interest_suggestion_falls_back_to_lead_fields(monkeypatch):
    monkeypatch.setattr(analysis, 'llm_json_chat', lambda **kwargs: {
        'summary': 'x', 'lead_fields': {'interested_in': {'value': ['pricing'], 'said_by': 'Person 2'}},
    })
    assert analysis.analyse_segments(TWO_SPEAKERS)['suggested_interested_in'] == ['pricing']


def test_the_demo_is_normalised(monkeypatch):
    monkeypatch.setattr(analysis, 'llm_json_chat', lambda **kwargs: {'summary': 'x', 'demo': {
        'requested': True, 'date': '2026-10-14', 'time': '15:00', 'duration_minutes': '45',
        'attendees': ['their CTO', ''], 'notes': ' Badge  flow ', 'said_as': 'next Tuesday at 3', 'confidence': 0.9,
    }})
    assert analysis.analyse_segments(TWO_SPEAKERS)['demo'] == {
        'requested': True, 'date': '2026-10-14', 'time': '15:00', 'duration_minutes': 45,
        'attendees': ['their CTO'], 'notes': 'Badge flow', 'said_as': 'next Tuesday at 3', 'confidence': 0.9,
    }


@pytest.mark.parametrize('demo', [
    {'requested': 'yes', 'date': '14/10/2026', 'time': '3pm', 'duration_minutes': 2},
    {'requested': False, 'date': '2026-02-30', 'time': '24:00', 'duration_minutes': 600},
    'tomorrow',
])
def test_a_demo_with_unusable_parts_keeps_nothing_it_cannot_trust(monkeypatch, demo):
    monkeypatch.setattr(analysis, 'llm_json_chat', lambda **kwargs: {'summary': 'x', 'demo': demo})
    result = analysis.analyse_segments(TWO_SPEAKERS)['demo']
    assert (result['requested'], result['date'], result['time'], result['duration_minutes']) == (False, None, None, None)


def test_the_recording_time_is_sent_only_when_known(llm):
    from datetime import datetime
    from zoneinfo import ZoneInfo

    analysis.analyse_segments(TWO_SPEAKERS)
    recorded = datetime(2026, 10, 10, 14, 5, tzinfo=ZoneInfo('Asia/Kolkata'))
    analysis.analyse_segments(TWO_SPEAKERS, recorded=recorded)
    analysis.analyse_segments(segments(('', 'Met John, call him Friday.')), note=True, recorded=recorded)

    without, with_time, note = llm['calls']
    assert without['user'].startswith('Transcript:\n')
    calendar = recording_time.calendar_line(recorded)
    assert with_time['user'].startswith(f'Recorded: Saturday 2026-10-10 14:05 (Asia/Kolkata)\n{calendar}\nTranscript:\n')
    assert note['user'].startswith(f'Recorded: Saturday 2026-10-10 14:05 (Asia/Kolkata)\n{calendar}\nVoice note:\n')
    for prompt in (analysis.SYSTEM_PROMPT, analysis.NOTE_SYSTEM_PROMPT):
        assert '"lead_fields"' in prompt and '"demo"' in prompt and '"budget_as_said"' in prompt
        assert 'Without the Recorded line, every date' in prompt and 'never guess' in prompt


def test_a_voice_note_never_keeps_a_said_by(llm):
    """A note has one unnamed voice, so there is no speaker to point at (its prompt asks for null)."""
    llm['said_by'] = 'Person 1'
    result = analysis.analyse_segments(segments(('', 'Met John from ABC Corp, wants a demo.')), note=True)
    assert result['contact_details']['said_by'] is None
    assert result['contact_details']['company'] == 'ABC Corp'


# --- dates: a calendar to look days up in, and a demo day as the follow-up --------------------

def test_the_calendar_names_next_weeks_days_so_the_model_looks_them_up():
    from datetime import datetime
    from zoneinfo import ZoneInfo

    line = recording_time.calendar_line(datetime(2026, 11, 11, 20, 10, tzinfo=ZoneInfo('Asia/Kolkata')))  # a Wednesday

    assert line.startswith('Calendar: Thu 2026-11-12, Fri 2026-11-13, ')
    assert 'Mon 2026-11-16' in line and 'Wed 2026-11-18' in line and line.count(', ') == 13
    assert 'Wed 2026-11-25.' in line  # the 14th day ahead is the last
    assert '"Next week" is the week starting Mon 2026-11-16' in line
    assert 'never count days yourself' in analysis.SYSTEM_PROMPT and 'Calendar' in analysis.NOTE_SYSTEM_PROMPT


def test_on_a_sunday_next_week_starts_the_next_day():
    from datetime import datetime
    from zoneinfo import ZoneInfo

    line = recording_time.calendar_line(datetime(2026, 11, 15, 10, 0, tzinfo=ZoneInfo('Asia/Kolkata')))

    assert '"Next week" is the week starting Mon 2026-11-16' in line


def demo_reply(demo, **lead_fields):
    return {
        'summary': 'Booked a demo.', 'contact_details': {'name': 'Priya', 'said_by': 'Person 2'},
        'demo': demo, 'lead_fields': lead_fields,
    }


TWO = segments(('Person 1', 'Can we do a demo next Monday at 10?'), ('Person 2', 'Yes, Monday works.'))


@pytest.mark.parametrize('time, expected', [('10:00', '2026-11-16 10:00'), (None, '2026-11-16')])
def test_an_agreed_demo_day_becomes_the_follow_up_date(monkeypatch, time, expected):
    monkeypatch.setattr(analysis, 'llm_json_chat', lambda **kwargs: demo_reply(
        {'requested': True, 'date': '2026-11-16', 'time': time, 'confidence': 0.9}))

    follow_up = analysis.analyse_segments(TWO)['lead_fields']['next_follow_up_date']

    assert follow_up == {'value': expected, 'confidence': 0.9, 'said_by': 'Person 2'}


def test_a_follow_up_day_the_model_gave_is_kept_over_the_demo_day(monkeypatch):
    monkeypatch.setattr(analysis, 'llm_json_chat', lambda **kwargs: demo_reply(
        {'requested': True, 'date': '2026-11-16', 'confidence': 0.9},
        next_follow_up_date={'value': '2026-11-13', 'confidence': 0.95, 'said_by': 'Person 2'}))

    assert analysis.analyse_segments(TWO)['lead_fields']['next_follow_up_date']['value'] == '2026-11-13'


@pytest.mark.parametrize('demo', [
    {'requested': False, 'date': '2026-11-16'},  # a day mentioned, no demo agreed
    {'requested': True, 'date': None},  # "a demo next week", no day
])
def test_no_agreed_demo_day_means_no_follow_up_from_it(monkeypatch, demo):
    monkeypatch.setattr(analysis, 'llm_json_chat', lambda **kwargs: demo_reply(demo))

    assert 'next_follow_up_date' not in analysis.analyse_segments(TWO)['lead_fields']
