"""Real names for Person 1 / Person 2 after the final pass, only when clearly known; never over a person's rename."""
import pytest
from rest_framework.test import APIClient

from apps.conversations import tasks
from apps.conversations.models import Conversation, ConversationSegment
from apps.conversations.services import analysis, speaker_naming
from apps.conversations.services.lead_link import link_lead
from apps.conversations.services.speaker_naming import name_speakers
from apps.leads.models import Lead, Person
from apps.leads.models.activity import LeadActivity

pytestmark = pytest.mark.django_db

STAFF_LINE = 'Hi, welcome to our booth, I am Priya.'
VISITOR_LINE = "Thanks. I'm Arun from Bluewave, we run 20 shows."


@pytest.fixture
def recorder(member):
    member.user.name = 'Priya Sharma'
    member.user.save(update_fields=['name'])
    return member


def recording(member, lead=None, lines=((('1', 'Person 1'), STAFF_LINE), (('2', 'Person 2'), VISITOR_LINE))):
    conversation = Conversation.objects.create(
        event=member.event, lead=lead, created_by=member.user, status=Conversation.Status.PROCESSING,
        speaker_names={label: name for (label, name), _ in lines},
    )
    for order, ((label, name), text) in enumerate(lines):
        ConversationSegment.objects.create(conversation=conversation, order=order, speaker_label=label,
                                           speaker=name, text=text)
    return conversation


def who(name=None, role=None, evidence='', confidence=0.95):
    return {'name': name, 'role': role, 'evidence': evidence, 'confidence': confidence}


@pytest.fixture
def llm(monkeypatch):
    state = {'speakers': {}, 'calls': [], 'contact': {}}

    def llm_json_chat(*, system, user):
        state['calls'].append(user)
        return {'summary': 'Arun from Bluewave runs 20 shows.', 'speaker_names': state['speakers'],
                'contact_details': state['contact']}

    monkeypatch.setattr(analysis, 'llm_json_chat', llm_json_chat)
    return state


def finish(conversation):
    tasks._finish_with_analysis(conversation.id, '')
    conversation.refresh_from_db()
    return conversation


def names(conversation):
    return dict(conversation.speaker_names)


def segment_speakers(conversation):
    return list(conversation.segments.order_by('order').values_list('speaker', flat=True))


# --- naming --------------------------------------------------------------------------------

def test_spoken_names_replace_person_n_in_names_and_segments(llm, recorder):
    llm['speakers'] = {
        'Person 1': who('Priya', 'staff', 'I am Priya'),
        'Person 2': who('Arun', 'visitor', "I'm Arun from Bluewave"),
    }
    conversation = finish(recording(recorder))

    assert names(conversation) == {'1': 'Priya Sharma', '2': 'Arun'}
    assert segment_speakers(conversation) == ['Priya Sharma', 'Arun']
    assert conversation.speaker_meta == {
        '1': {'source': 'ai', 'role': 'staff', 'recorder': True, 'default': 'Person 1'},
        '2': {'source': 'ai', 'role': 'visitor', 'recorder': False, 'default': 'Person 2'},
    }
    # Live preview is untouched.
    assert conversation.live_segments == []


def test_the_model_gets_the_recorder_and_the_lead_and_keys_by_label(llm, recorder, make_lead):
    lead = make_lead(recorder.workspace, recorder.event)
    finish(recording(recorder, lead))

    [user] = llm['calls']
    assert 'Recorder (the staff member who recorded this): Priya Sharma\n' in user
    assert 'Linked lead (may be wrong): Booth Visitor\nTranscript:\n' in user


@pytest.mark.parametrize('entry', [
    who('Arun', 'visitor', "I'm Arun from Bluewave", confidence=0.6),  # unsure
    who('Arun', 'visitor', 'my name is Arun'),  # evidence not in their own lines
    who('Arun', 'visitor', 'welcome to our booth'),  # evidence is the other speaker's
    who('Rahul', 'visitor', "I'm Arun from Bluewave"),  # name not in the evidence
    who('Arun', 'visitor', "I'm Arun from Bluewave", confidence=None),  # no confidence given
])
def test_a_name_that_is_not_clearly_their_own_keeps_person_n(llm, recorder, entry):
    llm['speakers'] = {'Person 2': entry}
    conversation = finish(recording(recorder))
    assert names(conversation)['2'] == 'Person 2'
    assert '2' not in conversation.speaker_meta


def test_the_only_staff_speaker_is_the_recorder_when_no_name_was_said(llm, recorder):
    llm['speakers'] = {'Person 1': who(None, 'staff', 'welcome to our booth')}
    conversation = finish(recording(recorder))
    assert names(conversation) == {'1': 'Priya Sharma', '2': 'Person 2'}
    assert conversation.speaker_meta['1']['recorder'] is True


def test_with_two_staff_speakers_neither_becomes_the_recorder_by_role_alone(llm, recorder):
    lines = ((('1', 'Person 1'), 'Welcome to our booth.'), (('2', 'Person 2'), 'Our product does badges.'),
             (('3', 'Person 3'), "I'm Arun from Bluewave."))
    llm['speakers'] = {'Person 1': who(None, 'staff', 'welcome to our booth'),
                       'Person 2': who(None, 'staff', 'our product does badges'),
                       'Person 3': who('Arun', 'visitor', "I'm Arun from Bluewave")}
    conversation = finish(recording(recorder, lines=lines))
    assert names(conversation) == {'1': 'Person 1', '2': 'Person 2', '3': 'Arun'}


def test_the_visitor_takes_the_linked_leads_full_name(llm, recorder, make_lead):
    lead = make_lead(recorder.workspace, recorder.event)  # Booth Visitor
    Lead.objects.filter(id=lead.id).update(first_name='Arun', last_name='Kumar', display_name='Arun Kumar')
    lead.refresh_from_db()
    llm['speakers'] = {'Person 2': who('Arun', 'visitor', "I'm Arun from Bluewave")}
    conversation = finish(recording(recorder, lead))
    assert names(conversation)['2'] == 'Arun Kumar'


def test_an_identified_visitor_who_said_no_name_takes_the_leads_name(llm, recorder, make_lead):
    lead = make_lead(recorder.workspace, recorder.event)
    llm['speakers'] = {'Person 2': who(None, 'visitor', 'we run 20 shows')}
    conversation = finish(recording(recorder, lead))
    assert names(conversation)['2'] == 'Booth Visitor'


def test_a_spoken_name_that_differs_from_the_lead_wins(llm, recorder, make_lead):
    lead = make_lead(recorder.workspace, recorder.event)  # Booth Visitor: maybe the wrong lead
    llm['speakers'] = {'Person 2': who('Arun', 'visitor', "I'm Arun from Bluewave")}
    conversation = finish(recording(recorder, lead))
    assert names(conversation)['2'] == 'Arun'


def test_two_speakers_with_the_same_name_both_keep_person_n(llm, recorder):
    lines = ((('1', 'Person 1'), "I'm Arun, I run the booth."), (('2', 'Person 2'), "I'm Arun from Bluewave."))
    llm['speakers'] = {'Person 1': who('Arun', None, "I'm Arun"), 'Person 2': who('arun', 'visitor', "I'm Arun")}
    conversation = finish(recording(recorder, lines=lines))
    assert names(conversation) == {'1': 'Person 1', '2': 'Person 2'}


def test_only_one_person_spoke(llm, recorder):
    lines = ((('1', 'Person 1'), "I'm Arun from Bluewave, just looking."),)
    llm['speakers'] = {'Person 1': who('Arun', 'visitor', "I'm Arun from Bluewave")}
    conversation = finish(recording(recorder, lines=lines))
    assert names(conversation) == {'1': 'Arun'}


def test_names_never_said_and_no_lead_keep_person_n(llm, recorder):
    llm['speakers'] = {}
    conversation = finish(recording(recorder))
    assert names(conversation) == {'1': 'Person 1', '2': 'Person 2'}
    assert conversation.speaker_meta == {}


def test_a_voice_note_is_never_named(llm, recorder, make_lead):
    note = recording(recorder, make_lead(recorder.workspace, recorder.event))
    Conversation.objects.filter(id=note.id).update(mode=Conversation.Mode.NOTE)
    llm['speakers'] = {'Person 2': who('Arun', 'visitor', "I'm Arun from Bluewave")}
    note = finish(note)
    assert names(note) == {'1': 'Person 1', '2': 'Person 2'}


# --- people's renames, links later, lead sync ---------------------------------------------

def test_a_persons_rename_is_never_overwritten(llm, recorder, make_lead):
    llm['speakers'] = {'Person 2': who(None, 'visitor', 'we run 20 shows')}
    conversation = finish(recording(recorder))
    client = APIClient()
    client.force_authenticate(user=recorder.user)
    url = f'/api/v1/{recorder.workspace.id}/conversations/{conversation.id}/speakers/'
    assert client.patch(url, {'speaker_names': {'2': 'Mr. Kumar'}}, format='json').status_code == 200
    conversation.refresh_from_db()
    assert conversation.speaker_meta['2']['source'] == 'person'

    # Linking a lead would name the identified visitor - but a person already did.
    link_lead(conversation.id, make_lead(recorder.workspace, recorder.event))
    name_speakers(conversation.id)

    conversation.refresh_from_db()
    assert names(conversation)['2'] == 'Mr. Kumar'
    assert segment_speakers(conversation)[1] == 'Mr. Kumar'


def test_a_name_the_ai_gave_is_replaced_by_a_persons_rename(llm, recorder):
    llm['speakers'] = {'Person 2': who('Arun', 'visitor', "I'm Arun, from Bluewave")}
    conversation = finish(recording(recorder))
    assert names(conversation)['2'] == 'Arun'  # punctuation in the evidence doesn't matter
    client = APIClient()
    client.force_authenticate(user=recorder.user)
    url = f'/api/v1/{recorder.workspace.id}/conversations/{conversation.id}/speakers/'

    client.patch(url, {'speaker_names': {'2': 'Arun K.'}}, format='json')
    name_speakers(conversation.id)

    conversation.refresh_from_db()
    assert names(conversation)['2'] == 'Arun K.'


def test_a_swap_by_a_person_marks_both_labels(llm, recorder):
    conversation = finish(recording(recorder))
    client = APIClient()
    client.force_authenticate(user=recorder.user)
    url = f'/api/v1/{recorder.workspace.id}/conversations/{conversation.id}/speakers/'
    body = client.patch(url, {'speaker_names': {'1': 'Person 2', '2': 'Person 1'}}, format='json').json()
    assert {label: meta['source'] for label, meta in body['speaker_meta'].items()} == {'1': 'person', '2': 'person'}


def test_linking_a_lead_later_names_the_identified_visitor(llm, recorder, make_lead):
    llm['speakers'] = {'Person 2': who(None, 'visitor', 'we run 20 shows')}
    conversation = finish(recording(recorder))
    assert names(conversation)['2'] == 'Person 2'

    link_lead(conversation.id, make_lead(recorder.workspace, recorder.event))

    conversation.refresh_from_db()
    assert names(conversation)['2'] == 'Booth Visitor'
    assert segment_speakers(conversation)[1] == 'Booth Visitor'


def test_said_by_follows_the_new_name_so_lead_sync_still_fills_fields(llm, recorder):
    person = Person.objects.create(full_name='Arun')
    lead = Lead.objects.create(workspace=recorder.workspace, event=recorder.event, person=person, first_name='Arun')
    llm['speakers'] = {'Person 2': who('Arun', 'visitor', "I'm Arun from Bluewave")}
    llm['contact'] = {'company': 'Bluewave', 'said_by': 'Person 2'}

    conversation = finish(recording(recorder, lead))

    assert conversation.analysis['contact_details']['said_by'] == 'Arun'
    lead.refresh_from_db()
    assert lead.company == 'Bluewave'
    activity =LeadActivity.objects.get(id=conversation.lead_activity_id)
    assert 'AI added from conversation: company (said by Arun).' in activity.details


def test_a_naming_failure_never_fails_the_conversation(llm, recorder, monkeypatch):
    def boom(conversation):
        raise RuntimeError('naming broke')

    monkeypatch.setattr(speaker_naming, 'proposed_names', boom)
    llm['speakers'] = {'Person 2': who('Arun', 'visitor', "I'm Arun from Bluewave")}
    conversation = finish(recording(recorder))
    assert conversation.status == Conversation.Status.READY
    assert names(conversation) == {'1': 'Person 1', '2': 'Person 2'}


def test_the_api_shows_speaker_meta(llm, recorder):
    llm['speakers'] = {'Person 2': who('Arun', 'visitor', "I'm Arun from Bluewave")}
    conversation = finish(recording(recorder))
    client = APIClient()
    client.force_authenticate(user=recorder.user)
    body = client.get(f'/api/v1/{recorder.workspace.id}/conversations/{conversation.id}/').json()
    assert body['speaker_names']['2'] == 'Arun'
    assert body['speaker_meta']['2']['source'] == 'ai'
