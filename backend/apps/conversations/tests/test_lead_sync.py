"""Writing a finished conversation's AI analysis onto its lead: note, activity, interest level, contacts, score."""
import uuid
from types import SimpleNamespace

import pytest

from apps.conversations import tasks
from apps.conversations.models import Conversation, ConversationLeadFill, ConversationSegment
from apps.conversations.services import analysis, lead_sync
from apps.conversations.services.lead_sync import ACTIVITY_ACTION, clean_email, clean_phone, note_body
from apps.leads.models import Lead, Person
from apps.leads.models.activity import LeadActivity
from apps.leads.models.note import LeadNote
from apps.leads.services.lead_notes import add_lead_note, update_lead_note_body
from apps.users.models import BusinessCard

pytestmark = pytest.mark.django_db

REPLY = {
    'summary': 'Visitor runs 20 trade shows a year.\nBadge printing is a pain point.\nAsked about pricing.',
    'key_points': ['20 shows a year'],
    'action_items': ['Send pricing deck', 'Book a demo', 'Share a case study', 'Call next month'],
    'contact_details': {},
    'interest_level': {'level': 'hot', 'reason': 'Asked for a quote'},
    'products_or_topics': ['badges', 'pricing'],
    'suggested_interested_in': ['pricing', 'Product_Demo', 'gardening', 'pricing'],
}

FIRST_NOTE = (
    'AI conversation summary\n'
    'Visitor runs 20 trade shows a year.\n'
    'Badge printing is a pain point.\n'
    'Next steps: Send pricing deck; Book a demo; Share a case study'
)


@pytest.fixture
def llm(monkeypatch):
    """The AI's reply for the next analysis; a test changes `state['reply']` between runs."""
    state = {'reply': dict(REPLY)}

    def llm_json_chat(*, system, user):
        reply = state['reply']
        if isinstance(reply, Exception):
            raise reply
        return reply

    monkeypatch.setattr(analysis, 'llm_json_chat', llm_json_chat)
    return state


@pytest.fixture
def lead(member, make_lead):
    return make_lead(member.workspace, member.event)


def _conversation(member, lead=None, mode=Conversation.Mode.CONVERSATION):
    conversation = Conversation.objects.create(
        event=member.event, lead=lead, created_by=member.user, status=Conversation.Status.PROCESSING, mode=mode,
    )
    ConversationSegment.objects.create(conversation=conversation, order=0, speaker_label='A', speaker='Person 1',
                                       text='Hello, welcome to our booth.')
    ConversationSegment.objects.create(conversation=conversation, order=1, speaker_label='B', speaker='Person 2',
                                       text="Hi, I'm Rahul from Acme Expos.")
    return conversation


@pytest.fixture
def conversation(member, lead):
    return _conversation(member, lead)


def finish(conversation):
    """The end of the post-session pass: analysis, then the lead update."""
    tasks._finish_with_analysis(conversation.id, '')
    conversation.refresh_from_db()
    return conversation


def ai_activities(lead):
    return list(LeadActivity.objects.filter(lead=lead, action=ACTIVITY_ACTION))


def with_level(level, summary=None):
    reply = dict(REPLY, interest_level={'level': level, 'reason': ''})
    if summary:
        reply['summary'] = summary
    return reply


# --- note ---------------------------------------------------------------------------------

def test_note_is_written_once_by_the_recorder_and_mirrored_like_a_normal_note(llm, conversation, lead, member):
    finish(conversation)

    [note] = LeadNote.objects.filter(lead=lead)
    assert note.body == FIRST_NOTE
    assert len(note.body.splitlines()) == 4
    assert note.created_by == member.user
    assert conversation.lead_note_id == note.id
    lead.refresh_from_db()
    assert lead.notes == FIRST_NOTE  # add_lead_note's Lead.notes mirror, same as the app


@pytest.mark.parametrize('person_note_first', [False, True])
def test_rerun_updates_the_same_note_and_swaps_its_text_in_lead_notes(llm, conversation, lead, member,
                                                                     person_note_first):
    if person_note_first:
        add_lead_note(lead=lead, body='Met at booth 4', created_by=member.user)
    finish(conversation)
    note_id = conversation.lead_note_id

    llm['reply'] = dict(REPLY, summary='Visitor wants 500 badges.\nNeeds them by March.')
    finish(conversation)

    new_note = 'AI conversation summary\nVisitor wants 500 badges.\nNeeds them by March.\n' \
               'Next steps: Send pricing deck; Book a demo; Share a case study'
    assert conversation.lead_note_id == note_id
    assert LeadNote.objects.get(id=note_id).body == new_note
    assert LeadNote.objects.filter(lead=lead).count() == (2 if person_note_first else 1)
    lead.refresh_from_db()
    expected = f'Met at booth 4\n\n{new_note}' if person_note_first else new_note
    assert lead.notes == expected  # the old summary is replaced, not left behind or duplicated


def test_running_twice_on_the_same_analysis_writes_nothing_new(llm, conversation, lead):
    finish(conversation)
    finish(conversation)

    assert LeadNote.objects.filter(lead=lead).count() == 1
    assert len(ai_activities(lead)) == 1
    lead.refresh_from_db()
    assert lead.notes == FIRST_NOTE


def test_a_note_a_person_edited_is_never_overwritten(llm, conversation, lead):
    finish(conversation)
    note = LeadNote.objects.get(id=conversation.lead_note_id)
    update_lead_note_body(note=note, body='Rep: call him Monday about pricing')

    llm['reply'] = dict(REPLY, summary='Something new entirely.')
    finish(conversation)

    note.refresh_from_db()
    assert note.body == 'Rep: call him Monday about pricing'
    assert LeadNote.objects.filter(lead=lead).count() == 1


def test_a_note_a_person_deleted_is_not_recreated(llm, conversation, lead):
    finish(conversation)
    LeadNote.objects.filter(id=conversation.lead_note_id).delete()

    llm['reply'] = dict(REPLY, summary='Something new entirely.')
    finish(conversation)

    assert not LeadNote.objects.filter(lead=lead).exists()
    assert len(ai_activities(lead)) == 1


# --- activity -----------------------------------------------------------------------------

def test_one_activity_with_the_summary_and_a_short_conversation_reference(llm, conversation, lead, member):
    finish(conversation)

    [activity] = ai_activities(lead)
    assert activity.user == member.user
    assert activity.details == (
        f'Recorded a booth conversation (conv {str(conversation.id)[:8]}). '
        'AI summary: Visitor runs 20 trade shows a year. AI set interest level to Hot.'
    )
    assert str(conversation.id) not in activity.details  # short reference only
    assert activity.changes == {'event_interest_level': {'old': None, 'new': 'hot'}}
    assert conversation.lead_activity_id == activity.id

    llm['reply'] = with_level('warm', summary='Visitor cooled down after hearing the price.')
    finish(conversation)

    [again] = ai_activities(lead)
    assert again.id == activity.id
    assert again.changes == {'event_interest_level': {'old': None, 'new': 'warm'}}
    assert again.details.endswith('AI summary: Visitor cooled down after hearing the price. '
                                  'AI set interest level to Warm.')


# --- interest level -----------------------------------------------------------------------

def test_empty_interest_level_is_set_by_the_ai(llm, conversation, lead):
    finish(conversation)

    lead.refresh_from_db()
    assert lead.event_interest_level == 'hot'


def test_interest_level_the_ai_set_is_updated_by_a_later_analysis(llm, conversation, lead, member):
    finish(conversation)

    llm['reply'] = with_level('warm')
    second = _conversation(member, lead)  # a second chat with the same visitor
    finish(second)

    lead.refresh_from_db()
    assert lead.event_interest_level == 'warm'
    [activity] = LeadActivity.objects.filter(id=second.lead_activity_id)
    assert activity.changes == {'event_interest_level': {'old': 'hot', 'new': 'warm'}}


def test_interest_level_a_person_set_is_never_touched(llm, conversation, lead, member):
    Lead.objects.filter(id=lead.id).update(event_interest_level='cold')
    LeadActivity.objects.create(lead=lead, user=member.user, action='lead_updated', details='Updated',
                                changes={'event_interest_level': {'old': None, 'new': 'cold'}})

    finish(conversation)

    lead.refresh_from_db()
    assert lead.event_interest_level == 'cold'
    [activity] = ai_activities(lead)
    assert activity.changes == {}
    assert 'interest level' not in activity.details


def test_a_person_changing_the_ai_value_takes_it_over(llm, conversation, lead, member):
    finish(conversation)  # AI sets hot
    Lead.objects.filter(id=lead.id).update(event_interest_level='cold')
    LeadActivity.objects.create(lead=lead, user=member.user, action='lead_updated', details='Updated',
                                changes={'event_interest_level': {'old': 'hot', 'new': 'cold'}})

    llm['reply'] = with_level('warm')
    finish(conversation)

    lead.refresh_from_db()
    assert lead.event_interest_level == 'cold'


def test_a_value_changed_without_an_activity_counts_as_a_persons(llm, conversation, lead):
    """Recapture and Attio sync-back write the field without logging an activity."""
    finish(conversation)  # AI sets hot
    Lead.objects.filter(id=lead.id).update(event_interest_level='cold')

    llm['reply'] = with_level('warm')
    finish(conversation)

    lead.refresh_from_db()
    assert lead.event_interest_level == 'cold'


def test_a_value_present_before_any_history_counts_as_a_persons(llm, conversation, lead):
    Lead.objects.filter(id=lead.id).update(event_interest_level='warm')  # e.g. chosen at card scan

    finish(conversation)

    lead.refresh_from_db()
    assert lead.event_interest_level == 'warm'


def test_no_level_in_the_analysis_leaves_the_lead_alone(llm, conversation, lead):
    llm['reply'] = with_level(None)

    finish(conversation)

    lead.refresh_from_db()
    assert lead.event_interest_level is None
    [activity] = ai_activities(lead)
    assert activity.changes == {}


@pytest.mark.parametrize('before', [None, 'warm'])
def test_once_a_person_cleared_the_interest_level_the_ai_never_sets_it(llm, conversation, lead, member, before):
    """Stricter rule: any recorded change by a person (set or clear) locks the field for the AI."""
    LeadActivity.objects.create(lead=lead, user=member.user, action='lead_updated', details='Updated',
                                changes={'event_interest_level': {'old': before or 'hot', 'new': None}})

    finish(conversation)

    lead.refresh_from_db()
    assert lead.event_interest_level is None
    assert ai_activities(lead)[0].changes == {}


def test_a_person_clearing_the_ai_value_stops_the_ai_for_good(llm, conversation, lead, member):
    finish(conversation)  # AI sets hot
    Lead.objects.filter(id=lead.id).update(event_interest_level=None)
    LeadActivity.objects.create(lead=lead, user=member.user, action='lead_updated', details='Updated',
                                changes={'event_interest_level': {'old': 'hot', 'new': None}})

    llm['reply'] = with_level('warm')
    finish(_conversation(member, lead))

    lead.refresh_from_db()
    assert lead.event_interest_level is None


def test_a_value_cleared_without_an_activity_is_not_refilled(llm, conversation, lead):
    finish(conversation)  # AI sets hot
    Lead.objects.filter(id=lead.id).update(event_interest_level=None)

    finish(conversation)

    lead.refresh_from_db()
    assert lead.event_interest_level is None


# --- contact details ----------------------------------------------------------------------

VISITOR = {
    'name': 'Rahul Mehta', 'company': 'Acme Expos', 'email': 'Rahul@AcmeExpos.com', 'phone': '98765 43210',
    'role': 'Operations Head', 'said_by': 'Person 2',
}


def with_contacts(**overrides):
    return dict(REPLY, contact_details={**VISITOR, **overrides})


@pytest.fixture
def bare_lead(member):
    """A lead captured with only a name: every contact field empty."""
    person = Person.objects.create(full_name='Booth Visitor')
    return Lead.objects.create(workspace=member.workspace, event=member.event, person=person, first_name='Booth')


@pytest.fixture
def bare_conversation(member, bare_lead):
    return _conversation(member, bare_lead)


def other_lead(member, **fields):
    person = Person.objects.create(full_name='Someone Else', primary_email=f'{uuid.uuid4().hex[:8]}@else.com')
    return Lead.objects.create(workspace=member.workspace, event=member.event, person=person,
                               first_name='Priya', display_name='Priya Nair', **fields)


def test_empty_contact_fields_are_filled_from_what_the_visitor_said(llm, bare_conversation, bare_lead):
    llm['reply'] = with_contacts()

    finish(bare_conversation)

    bare_lead.refresh_from_db()
    assert (bare_lead.company, bare_lead.email, bare_lead.phone, bare_lead.job_title) == (
        'Acme Expos', 'rahul@acmeexpos.com', '+919876543210', 'Operations Head',
    )
    [activity] = ai_activities(bare_lead)
    assert activity.changes == {
        'event_interest_level': {'old': None, 'new': 'hot'},
        'company': {'old': None, 'new': 'Acme Expos'},
        'email': {'old': None, 'new': 'rahul@acmeexpos.com'},
        'phone': {'old': None, 'new': '+919876543210'},
        'job_title': {'old': None, 'new': 'Operations Head'},
    }
    assert activity.details.endswith(
        'AI added from conversation: company, email, phone, job title (said by Person 2). '
        'Check this email: it was taken from speech.'
    )


def test_values_already_on_the_lead_are_never_overwritten(llm, conversation, lead):
    Lead.objects.filter(id=lead.id).update(company='Old Co')
    llm['reply'] = with_contacts()
    email_before = lead.email

    finish(conversation)

    lead.refresh_from_db()
    assert lead.company == 'Old Co'
    assert lead.email == email_before
    assert (lead.phone, lead.job_title) == ('+919876543210', 'Operations Head')
    # A different email goes beside the lead's own, not over it.
    assert lead.additional_emails == [{'value': 'rahul@acmeexpos.com', 'label': 'other'}]
    details = ai_activities(lead)[0].details
    assert 'AI added from conversation: phone, job title, another email (said by Person 2).' in details
    assert 'Check this email' in details
    assert 'AI heard a different company: Acme Expos — check it.' in details


def test_a_different_phone_is_added_beside_the_leads_own_once(llm, conversation, lead):
    Lead.objects.filter(id=lead.id).update(phone='+91 90000 00001')
    llm['reply'] = with_contacts()

    finish(conversation)
    finish(conversation)  # a re-run adds nothing twice

    lead.refresh_from_db()
    assert lead.phone == '+91 90000 00001'
    assert lead.additional_phones == [{'value': '+919876543210', 'type': 'unknown', 'label': ''}]
    row = ConversationLeadFill.objects.get(lead=lead, field='phone')
    assert row.outcome == ConversationLeadFill.Outcome.ADDED


def test_an_extra_a_person_removed_is_not_added_again(llm, conversation, lead):
    Lead.objects.filter(id=lead.id).update(phone='+91 90000 00001')
    llm['reply'] = with_contacts()
    finish(conversation)
    Lead.objects.filter(id=lead.id).update(additional_phones=[])

    finish(conversation)

    lead.refresh_from_db()
    assert lead.additional_phones == []
    assert 'phone (removed by a person after the AI added it)' in ai_activities(lead)[0].details


def test_a_phone_the_lead_already_has_as_an_extra_is_not_added(llm, conversation, lead):
    Lead.objects.filter(id=lead.id).update(
        phone='+91 90000 00001', additional_phones=[{'value': '98765 43210', 'type': 'mobile', 'label': ''}],
    )
    llm['reply'] = with_contacts()

    finish(conversation)

    lead.refresh_from_db()
    assert lead.additional_phones == [{'value': '98765 43210', 'type': 'mobile', 'label': ''}]
    assert not ConversationLeadFill.objects.filter(lead=lead, field='phone').exists()


def test_invalid_email_and_phone_are_skipped_with_the_reason(llm, bare_conversation, bare_lead):
    llm['reply'] = with_contacts(email='rahul at acme expos dot com', phone='12345')

    finish(bare_conversation)

    bare_lead.refresh_from_db()
    assert bare_lead.email is None and bare_lead.phone is None
    assert bare_lead.company == 'Acme Expos'
    assert ai_activities(bare_lead)[0].details.endswith(
        'AI added from conversation: company, job title (said by Person 2). '
        'Not added: email (not a clear email address), phone (not a valid number).'
    )


@pytest.mark.parametrize('spoken, expected', [
    ('rahul at acme dot com', 'rahul@acme.com'),
    ('Rahul dot Mehta at the rate acme dot co dot in', 'rahul.mehta@acme.co.in'),
    ('rahul at the rate of acme dot com', 'rahul@acme.com'),
    ('RAHUL@ACME.COM', 'rahul@acme.com'),
    ('rahul @ acme . com', 'rahul@acme.com'),
    ('rahul at acme expos dot com', None),  # "acme expos": a guess, not a fact
    ('rahul at acme at gmail dot com', None),
    ('rahul acme dot com', None),
    ('rahul at acme', None),  # no domain ending
    ('at acme dot com', None),
])
def test_spoken_emails_are_converted_only_when_unambiguous(spoken, expected):
    assert clean_email(spoken)[0] == expected


@pytest.mark.parametrize('spoken, expected', [
    ('+91 98765 43210', '+919876543210'),
    ('098765 43210', '+919876543210'),
    ('98765-43210', '+919876543210'),
    ('+44 20 7946 0958', '+442079460958'),
    ('12345', None),
    ('9876543210123456', None),  # longer than E.164 allows
    ('nine eight seven six', None),
])
def test_phone_numbers_use_the_shared_normaliser(spoken, expected):
    assert clean_phone(spoken)[0] == expected


@pytest.mark.parametrize('field', ['email', 'phone', 'company', 'card_company'])
def test_a_team_members_own_details_block_the_whole_contact_block(llm, member, bare_conversation, bare_lead,
                                                                field):
    BusinessCard.objects.create(workspace=member.workspace, user=member.user, full_name='Staff Member',
                                company_name='Pana Outbound', work_email='staff@pana.events',
                                phone_country_code='+1', phone_number='9000000001')
    member.user.phone = '+919000000002'
    member.user.save(update_fields=['phone'])
    staff = {
        'email': {'email': member.user.email.upper()},
        'phone': {'phone': '90000 00002'},
        'company': {'company': member.workspace.name},
        'card_company': {'company': 'pana outbound'},
    }[field]
    llm['reply'] = with_contacts(**staff)

    finish(bare_conversation)

    bare_lead.refresh_from_db()
    assert (bare_lead.company, bare_lead.email, bare_lead.phone, bare_lead.job_title) == ('', None, None, '')
    assert ai_activities(bare_lead)[0].details.endswith(
        "Not added: contact details (they matched a team member's own details)."
    )


def test_nothing_is_filled_when_it_is_unclear_who_said_it(llm, bare_conversation, bare_lead):
    llm['reply'] = with_contacts(said_by=None)

    finish(bare_conversation)

    bare_lead.refresh_from_db()
    assert bare_lead.company == '' and bare_lead.email is None
    assert ai_activities(bare_lead)[0].details.endswith('Not added: contact details (speaker unclear).')


@pytest.mark.parametrize('said_by', ['Person 3', 'Me', 'Staff'])
def test_nothing_is_filled_when_the_ai_names_a_speaker_not_in_the_transcript(llm, bare_conversation, bare_lead,
                                                                           said_by):
    """Only Person 1 and Person 2 speak: any other said_by is dropped, so the lead is left alone."""
    llm['reply'] = with_contacts(said_by=said_by)

    finish(bare_conversation)

    assert bare_conversation.analysis['contact_details']['said_by'] is None
    bare_lead.refresh_from_db()
    assert bare_lead.company == '' and bare_lead.email is None
    assert ai_activities(bare_lead)[0].details.endswith('Not added: contact details (speaker unclear).')


def test_an_email_another_lead_has_is_not_filled_and_flagged(llm, member, bare_conversation, bare_lead):
    duplicate = other_lead(member, email='RAHUL@acmeexpos.com')
    llm['reply'] = with_contacts()

    finish(bare_conversation)

    bare_lead.refresh_from_db()
    assert bare_lead.email is None
    assert bare_lead.company == 'Acme Expos'  # the other fields still go in
    details = ai_activities(bare_lead)[0].details
    assert f'Possible duplicate: email also on lead Priya Nair (#{duplicate.slug}).' in details
    assert 'Check this email' not in details


def test_the_same_persons_other_lead_is_not_a_duplicate(llm, member, bare_conversation, bare_lead):
    Lead.objects.create(workspace=member.workspace, person=bare_lead.person, first_name='Booth',
                        email='rahul@acmeexpos.com')  # the same visitor at another event
    llm['reply'] = with_contacts()

    finish(bare_conversation)

    bare_lead.refresh_from_db()
    assert bare_lead.email == 'rahul@acmeexpos.com'


def test_a_phone_another_lead_has_is_not_filled_and_flagged(llm, member, bare_conversation, bare_lead):
    duplicate = other_lead(member, whatsapp_phone='+91-98765-43210')
    llm['reply'] = with_contacts()

    finish(bare_conversation)

    bare_lead.refresh_from_db()
    assert bare_lead.phone is None
    assert f'Possible duplicate: phone also on lead Priya Nair (#{duplicate.slug}).' in \
        ai_activities(bare_lead)[0].details


def test_a_field_a_person_cleared_is_not_refilled_on_a_rerun(llm, member, bare_conversation, bare_lead):
    llm['reply'] = with_contacts()
    finish(bare_conversation)
    Lead.objects.filter(id=bare_lead.id).update(email=None)
    LeadActivity.objects.create(lead=bare_lead, user=member.user, action='lead_updated', details='Updated',
                                changes={'email': {'old': 'rahul@acmeexpos.com', 'new': None}})

    finish(bare_conversation)

    bare_lead.refresh_from_db()
    assert bare_lead.email is None
    assert 'Not added: email (a person changed or cleared it before).' in ai_activities(bare_lead)[0].details


def test_a_rerun_never_changes_a_value_the_ai_filled(llm, bare_conversation, bare_lead):
    llm['reply'] = with_contacts()
    finish(bare_conversation)

    llm['reply'] = with_contacts(company='Different Co', email='other@acme.com')
    finish(bare_conversation)

    bare_lead.refresh_from_db()
    assert (bare_lead.company, bare_lead.email) == ('Acme Expos', 'rahul@acmeexpos.com')
    [activity] = ai_activities(bare_lead)
    assert activity.changes['company'] == {'old': None, 'new': 'Acme Expos'}


@pytest.fixture
def crm_pushes(request, monkeypatch):
    """Every automatic CRM push the lead signals make, by CRM; HubSpot and Pipedrive are connected."""
    from apps.integrations.services import credential_resolver, hubspot_service, pipedrive_service

    # Create the test's leads first: a new lead is pushed when it is created, which is not what we count.
    for name in ('lead', 'bare_lead', 'conversation', 'bare_conversation'):
        if name in request.fixturenames:
            request.getfixturevalue(name)
    pushed = []
    monkeypatch.setattr(credential_resolver, 'resolve_hubspot_auth', lambda ws: SimpleNamespace())
    monkeypatch.setattr(credential_resolver, 'resolve_pipedrive_auth', lambda ws: SimpleNamespace())
    monkeypatch.setattr(hubspot_service, 'push_lead_to_hubspot', lambda i, lead: pushed.append('hubspot') or (True, ''))
    monkeypatch.setattr(pipedrive_service, 'push_lead_to_pipedrive',
                        lambda i, lead: pushed.append('pipedrive') or (True, ''))
    return pushed


@pytest.mark.parametrize('mode', [Conversation.Mode.CONVERSATION, Conversation.Mode.NOTE])
def test_ai_filled_values_do_not_push_to_any_crm(llm, crm_pushes, member, bare_lead, mode):
    """Staff verify the lead and use "Push to CRM": the note, interest level and contacts stay local."""
    conversation = _conversation(member, bare_lead, mode=mode)
    llm['reply'] = with_contacts()

    finish(conversation)

    bare_lead.refresh_from_db()
    assert LeadNote.objects.filter(lead=bare_lead).count() == 1
    assert bare_lead.event_interest_level == 'hot'
    assert (bare_lead.email, bare_lead.company) == ('rahul@acmeexpos.com', 'Acme Expos')
    assert crm_pushes == []
    # Control: the guard is off again after the sync, so a normal save of the same field pushes.
    bare_lead.save(update_fields=['email'])
    assert sorted(crm_pushes) == ['hubspot', 'pipedrive']


def test_a_rerun_that_rewrites_the_ai_note_does_not_push(llm, crm_pushes, conversation, lead):
    finish(conversation)
    llm['reply'] = dict(REPLY, summary='Visitor runs 25 trade shows a year.\nWants pricing.', interest_level={
        'level': 'warm', 'reason': '',
    })

    tasks._finish_with_analysis(conversation.id, '')

    assert LeadNote.objects.get(lead=lead).body.splitlines()[1] == 'Visitor runs 25 trade shows a year.'
    lead.refresh_from_db()
    assert lead.event_interest_level == 'warm'
    assert crm_pushes == []


def test_a_failed_sync_leaves_crm_pushes_on(llm, crm_pushes, monkeypatch, conversation, lead):
    def boom(*args, **kwargs):
        raise RuntimeError('activity table locked')

    monkeypatch.setattr(lead_sync, '_sync_activity', boom)
    finish(conversation)

    lead.event_interest_level = 'warm'
    lead.save(update_fields=['event_interest_level', 'updated_at'])
    assert sorted(crm_pushes) == ['hubspot', 'pipedrive']


def test_the_guard_does_not_switch_off_an_outer_crm_sync():
    from apps.integrations.services.crm_sync.sync_guard import crm_sync_guard, is_syncing_contacts

    with crm_sync_guard():
        with lead_sync.no_automatic_crm_push():
            assert is_syncing_contacts()
        assert is_syncing_contacts()  # the CRM contact sync is still running
    assert not is_syncing_contacts()


# Regression for the CRM custom-fields work (a8879712, 9d64f5ba): a person's own changes still push,
# to every connected CRM (HubSpot and Pipedrive here).

def test_a_note_a_person_adds_still_pushes_to_hubspot(crm_pushes, member, lead):
    add_lead_note(lead=lead, body='Met at the booth; wants a demo next week.', created_by=member.user)
    assert crm_pushes and set(crm_pushes) == {'hubspot', 'pipedrive'}


def test_a_note_a_person_edits_still_pushes_to_hubspot(crm_pushes, member, lead):
    note = add_lead_note(lead=lead, body='Met at the booth.', created_by=member.user)
    crm_pushes.clear()

    update_lead_note_body(note=note, body='Met at the booth; follow up on Friday.')

    assert crm_pushes and set(crm_pushes) == {'hubspot', 'pipedrive'}


def test_an_interest_level_a_person_sets_still_pushes_to_hubspot(crm_pushes, lead):
    lead.event_interest_level = 'warm'
    lead.save(update_fields=['event_interest_level', 'updated_at'])
    assert sorted(crm_pushes) == ['hubspot', 'pipedrive']


def test_a_failure_rolls_back_the_contact_fill(llm, monkeypatch, bare_conversation, bare_lead):
    def boom(*args, **kwargs):
        raise RuntimeError('activity table locked')

    monkeypatch.setattr(lead_sync, '_sync_activity', boom)  # fails after the contacts were written
    llm['reply'] = with_contacts()

    finish(bare_conversation)

    assert bare_conversation.error_message == 'Lead update failed: activity table locked'
    bare_lead.refresh_from_db()
    assert (bare_lead.company, bare_lead.email, bare_lead.phone, bare_lead.job_title) == ('', None, None, '')


# --- score, suggestion --------------------------------------------------------------------

def test_lead_scores_are_recomputed_with_the_existing_scoring(llm, conversation, lead):
    assert lead.ai_lead_score is None

    finish(conversation)

    lead.refresh_from_db()
    assert lead.ai_lead_score is not None
    assert lead.icp_match_score is not None
    assert lead.ai_lead_breakdown['lead_temperature']['weighted'] == 15.0  # hot = 100 x 0.15
    assert lead.ai_lead_breakdown['notes_sentiment_source'] == 'keyword'  # LLM keys are blanked


def test_the_interest_suggestion_alone_is_never_written(llm, conversation, lead):
    """Only lead_fields.interested_in (with a speaker and confidence) fills the lead: test_lead_fields.py."""
    finish(conversation)

    assert conversation.analysis['suggested_interested_in'] == ['pricing', 'product_demo']
    lead.refresh_from_db()
    assert lead.interested_in == []


# --- nothing to do, failures ----------------------------------------------------------------

def test_without_a_lead_nothing_is_written(llm, member):
    conversation = finish(_conversation(member, lead=None))

    assert conversation.status == Conversation.Status.READY
    assert conversation.lead_note_id is None and conversation.lead_activity_id is None
    assert not LeadNote.objects.exists()
    assert not LeadActivity.objects.filter(action=ACTIVITY_ACTION).exists()


def test_a_failed_analysis_writes_nothing_to_the_lead(llm, conversation, lead):
    llm['reply'] = RuntimeError('No AI provider configured')

    finish(conversation)

    assert conversation.status == Conversation.Status.READY
    assert not LeadNote.objects.filter(lead=lead).exists()
    assert not ai_activities(lead)


def test_a_lead_update_failure_keeps_the_conversation_and_rolls_back_the_lead(llm, conversation, lead,
                                                                            monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError('activity table locked')

    monkeypatch.setattr(lead_sync, '_sync_activity', boom)  # fails after the note and level were written

    finish(conversation)

    assert conversation.status == Conversation.Status.READY
    assert conversation.analysis['summary'].startswith('Visitor runs')
    assert conversation.error_message == 'Lead update failed: activity table locked'
    assert conversation.lead_note_id is None
    assert not LeadNote.objects.filter(lead=lead).exists()
    lead.refresh_from_db()
    assert lead.event_interest_level is None
    assert not lead.notes


def test_note_body_is_short():
    long_line = 'word ' * 100
    body = note_body({'summary': f'{long_line}\nsecond\nthird', 'action_items': ['a', '', 'b']})
    lines = body.splitlines()
    assert lines[0] == 'AI conversation summary'
    assert len(lines[1]) <= 200 and lines[1].endswith('…')
    assert lines[2:] == ['second', 'Next steps: a; b']
    assert note_body({'summary': 'Only this.'}) == 'AI conversation summary\nOnly this.'
    assert note_body({'summary': '  '}) == ''


# --- nothing to summarise -----------------------------------------------------------------

def test_an_empty_analysis_gets_a_neutral_title_but_never_reaches_the_lead(llm, conversation, lead):
    llm['reply'] = {'summary': '', 'title': ''}

    finish(conversation)

    assert conversation.status == Conversation.Status.READY
    assert conversation.title == 'Short conversation'
    assert conversation.analysis['summary'] == analysis.NOTHING_TO_SUMMARISE
    assert conversation.analysis['nothing_to_summarise'] is True
    assert conversation.lead_note_id is None and conversation.lead_activity_id is None
    assert not LeadNote.objects.filter(lead=lead).exists()
    assert ai_activities(lead) == []
    lead.refresh_from_db()
    assert not lead.notes


def test_a_later_empty_analysis_keeps_the_note_already_written(llm, conversation, lead):
    finish(conversation)
    llm['reply'] = {'summary': ''}

    finish(conversation)

    assert [note.body for note in LeadNote.objects.filter(lead=lead)] == [FIRST_NOTE]


def test_note_body_is_empty_when_there_was_nothing_to_summarise():
    assert note_body({'summary': analysis.NOTHING_TO_SUMMARISE, 'nothing_to_summarise': True}) == ''
    assert note_body({'summary': analysis.NOTHING_TO_SUMMARISE, 'nothing_to_summarise': True}, voice_note=True) == ''
