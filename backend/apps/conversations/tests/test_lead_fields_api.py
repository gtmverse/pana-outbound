"""analysis.lead_fields with lists (email / phone / tags), its API shape, and what the lead gets from them."""
import pytest
from rest_framework.test import APIClient

from apps.conversations.api.serializers import API_LEAD_FIELDS, api_lead_fields
from apps.conversations.models import Conversation
from apps.conversations.services import analysis
from apps.conversations.services.lead_create import suggested_fields
from apps.conversations.services.lead_sync import sync_conversation_to_lead
from apps.leads.models import Lead, Person
from apps.tags.models import Tag

pytestmark = pytest.mark.django_db


def said(value, confidence=0.95, said_by='Person 2'):
    return {'value': value, 'confidence': confidence, 'said_by': said_by}


def reply(**lead_fields):
    return {
        'summary': 'Arun from BlueWave wants a demo.\nThey use Excel today.',
        'contact_details': {'name': 'Arun Kumar', 'said_by': 'Person 2'},
        'interest_level': {'level': 'hot', 'reason': 'Asked for a demo'},
        'lead_fields': lead_fields,
    }


def conversation_for(member, lead=None, tag_titles=(), **lead_fields):
    return Conversation.objects.create(
        workspace=member.workspace, event=member.event, lead=lead, created_by=member.user,
        status=Conversation.Status.READY, analysis=analysis.normalise_analysis(reply(**lead_fields), tag_titles),
    )


# --- normalising the model's reply --------------------------------------------------------------

def test_emails_and_phones_are_lists_each_value_once():
    fields = analysis.normalise_analysis(reply(
        email=[said('arun.kumar@bluewave.in'), said('ARUN.KUMAR@bluewave.in'), said('arun@gmail.com')],
        phone=said(9840012345),  # one object, as an older reply sends it; digits as a number
    ))['lead_fields']

    assert [entry['value'] for entry in fields['email']] == ['arun.kumar@bluewave.in', 'arun@gmail.com']
    assert fields['phone'] == [said('9840012345')]


def test_only_the_workspaces_own_tags_are_kept_as_written_there():
    fields = analysis.normalise_analysis(
        reply(tags=[said('trade show'), said('Made Up'), said('VIP')]), tag_titles=['Trade Show', 'VIP'],
    )['lead_fields']

    assert [entry['value'] for entry in fields['tags']] == ['Trade Show', 'VIP']


def test_consent_is_only_a_clear_true():
    assert analysis.normalise_analysis(reply(consent_given=said(True)))['lead_fields']['consent_given']['value'] is True
    assert 'consent_given' not in analysis.normalise_analysis(reply(consent_given=said(False)))['lead_fields']


def test_choice_fields_keep_only_the_lead_forms_values():
    fields = analysis.normalise_analysis(reply(
        preferred_contact_method=said('WhatsApp'), follow_up_reminder=said('none'), next_action=said('lunch'),
    ))['lead_fields']

    assert fields['preferred_contact_method']['value'] == 'whatsapp'
    assert 'follow_up_reminder' not in fields  # "none" is not something someone states
    assert 'next_action' not in fields


# --- the API's shape --------------------------------------------------------------------------

def test_the_api_sends_every_field_with_lists_and_blanks(member):
    conversation = conversation_for(
        member,
        email=[said('arun.kumar@bluewave.in')],
        city=said('Chennai'),
        interested_in=said(['product_demo', 'pricing']),
    )
    client = APIClient()
    client.force_authenticate(user=member.user)

    body = client.get(f'/api/v1/{member.workspace.id}/conversations/{conversation.id}/').json()

    fields = body['analysis']['lead_fields']
    assert list(fields) == list(API_LEAD_FIELDS)
    assert fields['email'] == [{'value': 'arun.kumar@bluewave.in', 'said_by': 'Person 2', 'confidence': 0.95}]
    assert (fields['phone'], fields['tags']) == ([], [])
    assert fields['city']['value'] == 'Chennai'
    assert fields['interested_in'] == {'value': 'product_demo', 'said_by': 'Person 2', 'confidence': 0.95}
    assert fields['website'] == {'value': '', 'said_by': '', 'confidence': None}
    assert fields['consent_given']['value'] is False
    assert fields['notes'] == {'value': conversation.analysis['summary'], 'said_by': 'from_conversation', 'confidence': None}
    assert fields['event_interest_level']['value'] == 'hot'
    assert fields['status']['value'] == ''
    assert (body['lead_id'], body['event_id'], body['is_lead_linked']) == ('', str(member.event.id), False)
    assert body['recorded_by']
    assert body['status'] == 'ready'  # the existing keys stay


def test_interested_in_returns_first_value_as_string_or_blank():
    assert api_lead_fields({
        'lead_fields': {'interested_in': {'value': ['product_demo'], 'said_by': None, 'confidence': None}},
    })['interested_in'] == {'value': 'product_demo', 'said_by': '', 'confidence': None}

    assert api_lead_fields({
        'lead_fields': {'interested_in': {'value': ['product_demo', 'pricing'], 'said_by': 'Person 2', 'confidence': 0.9}},
    })['interested_in'] == {'value': 'product_demo', 'said_by': 'Person 2', 'confidence': 0.9}

    assert api_lead_fields({
        'lead_fields': {'interested_in': {'value': [], 'said_by': 'Person 2', 'confidence': 0.5}},
    })['interested_in'] == {'value': '', 'said_by': '', 'confidence': None}

    assert api_lead_fields({'lead_fields': {}})['interested_in'] == {'value': '', 'said_by': '', 'confidence': None}

    assert api_lead_fields({
        'lead_fields': {'interested_in': {'value': 'pricing', 'said_by': '', 'confidence': None}},
    })['interested_in'] == {'value': 'pricing', 'said_by': '', 'confidence': None}


def test_an_analysis_from_before_the_lists_still_reads_as_lists():
    stored = {'summary': 'x', 'lead_fields': {'email': said('old@acme.com'), 'phone': said('98765 43210')}}

    fields = api_lead_fields(stored)

    assert [entry['value'] for entry in fields['email']] == ['old@acme.com']
    assert [entry['value'] for entry in fields['phone']] == ['98765 43210']


# --- what the lead and the form get -----------------------------------------------------------

def test_the_first_email_and_phone_fill_the_lead_the_rest_go_to_its_extras(member):
    lead = Lead.objects.create(workspace=member.workspace, event=member.event, first_name='Arun',
                               person=Person.objects.create(full_name='Arun'))
    conversation = conversation_for(
        member, lead,
        email=[said('arun.kumar@bluewave.in'), said('arun@gmail.com')],
        phone=[said('9840012345'), said('9840012346')],
    )

    sync_conversation_to_lead(conversation.id)

    lead.refresh_from_db()
    assert lead.email == 'arun.kumar@bluewave.in'
    assert lead.phone == '+919840012345'
    assert lead.additional_emails == [{'value': 'arun@gmail.com', 'label': 'other'}]
    assert lead.additional_phones == [{'value': '+919840012346', 'type': 'unknown', 'label': ''}]


def test_fitting_workspace_tags_join_the_leads_tags(member):
    vip = Tag.objects.create(workspace=member.workspace, title='VIP', color='red')
    hot = Tag.objects.create(workspace=member.workspace, title='Hot lead', color='orange')
    lead = Lead.objects.create(workspace=member.workspace, event=member.event, first_name='Arun',
                               person=Person.objects.create(full_name='Arun'),
                               tags=[{'tag_id': str(vip.tag_id), 'title': 'VIP', 'color': 'red'}])
    conversation = conversation_for(member, lead, tag_titles=['VIP', 'Hot lead'], tags=[said('VIP'), said('Hot lead')])

    sync_conversation_to_lead(conversation.id)

    lead.refresh_from_db()
    assert [tag['title'] for tag in lead.tags] == ['VIP', 'Hot lead']
    assert lead.tags[1]['tag_id'] == str(hot.tag_id)


def test_consent_and_reminder_are_offered_in_the_form_but_never_written_to_a_lead(member):
    lead = Lead.objects.create(workspace=member.workspace, event=member.event, first_name='Arun',
                               person=Person.objects.create(full_name='Arun'))
    conversation = conversation_for(member, lead, consent_given=said(True), follow_up_reminder=said('1_day_before'))

    sync_conversation_to_lead(conversation.id)

    lead.refresh_from_db()
    assert (lead.consent_given, lead.follow_up_reminder) == (False, '')
    form = suggested_fields(conversation)
    assert (form['consent_given'], form['follow_up_reminder']) == (True, '1_day_before')


def test_the_form_offers_the_extra_emails_and_phones_and_the_interest_level(member):
    conversation = conversation_for(
        member, email=[said('arun.kumar@bluewave.in'), said('arun@gmail.com')], linkedin_url=said('arun-kumar'),
    )

    form = suggested_fields(conversation)

    assert form['email'] == 'arun.kumar@bluewave.in'
    assert form['additional_emails'] == [{'value': 'arun@gmail.com', 'label': 'other'}]
    assert form['linkedin_url'] == 'https://www.linkedin.com/in/arun-kumar'
    assert form['event_interest_level'] == 'hot'
