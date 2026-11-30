"""POST /leads/ with source "conversation": source_id is the conversation, and the new lead is linked to it."""
import pytest
from rest_framework.test import APIClient, APIRequestFactory, force_authenticate

from apps.conversations.models import Conversation
from apps.conversations.services import analysis, lead_link
from apps.conversations.tests.test_lead_sync import REPLY, VISITOR
from apps.leads.models import Lead
from apps.leads.models.note import LeadNote
from apps.leads.views import LeadListCreateView
from apps.workspaces.models import WorkspaceMembership

pytestmark = pytest.mark.django_db


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def recorded(member, created_by=None):
    return Conversation.objects.create(
        workspace=member.workspace, event=member.event, created_by=created_by or member.user,
        status=Conversation.Status.READY,
        analysis=analysis.normalise_analysis(dict(REPLY, contact_details=VISITOR)),
    )


def body(conversation, **fields):
    return {'source': 'conversation', 'source_id': str(conversation.id), 'first_name': 'Rahul',
            'last_name': 'Mehta', 'email': 'rahul@acmeexpos.com', 'company': 'Acme Expos', **fields}


def post(member, data, user=None):
    return client_for(user or member.user).post(f'/api/v1/{member.workspace.id}/leads/', data, format='json')


def test_the_new_lead_is_created_and_linked_to_the_conversation(member):
    conversation = recorded(member)

    response = post(member, body(conversation))

    assert response.status_code == 201, response.json()
    lead = Lead.objects.get(id=response.json()['id'])
    assert lead.source == 'conversation'
    assert lead.event_id == member.event.id  # the conversation's event
    conversation.refresh_from_db()
    assert conversation.lead_id == lead.id
    assert LeadNote.objects.filter(lead=lead).exists()  # the AI summary, as for any linked lead
    assert lead.job_title == 'Operations Head'  # not sent: filled from what the visitor said


def test_a_field_the_person_sent_is_not_refilled_by_the_ai(member):
    conversation = recorded(member)

    response = post(member, body(conversation, job_title=''))

    assert response.status_code == 201
    assert Lead.objects.get(id=response.json()['id']).job_title == ''


def test_company_is_required_and_email_is_not(member):
    conversation = recorded(member)

    assert post(member, body(conversation, company='')).status_code == 400
    assert not Lead.objects.filter(workspace=member.workspace).exists()

    response = post(member, body(conversation, email=''))
    assert response.status_code == 201, response.json()


def test_extra_emails_and_phones_and_the_rest_of_the_form_are_saved(member):
    conversation = recorded(member)

    response = post(member, body(
        conversation, city='Chennai', interested_in=['pricing'], purchase_timeline='1_3_months',
        additional_emails=[{'value': 'rahul.m@gmail.com', 'label': 'personal'}],
        additional_phones=[{'value': '+91 90000 00002', 'type': 'mobile', 'label': ''}],
    ))

    assert response.status_code == 201, response.json()
    lead = Lead.objects.get(id=response.json()['id'])
    assert (lead.city, lead.interested_in, lead.purchase_timeline) == ('Chennai', ['pricing'], '1_3_months')
    assert [e['value'] for e in lead.additional_emails] == ['rahul.m@gmail.com']
    assert [p['value'] for p in lead.additional_phones] == ['+91 90000 00002']


def test_an_existing_lead_with_that_name_and_company_gets_the_conversation(member, make_lead):
    existing = make_lead(member.workspace, member.event)
    Lead.objects.filter(id=existing.id).update(company='Acme Expos')
    conversation = recorded(member)

    response = post(member, body(conversation, first_name='booth', last_name='visitor', email=existing.email))

    assert response.status_code == 200, response.json()  # the lead API's recapture
    assert Lead.objects.filter(workspace=member.workspace).count() == 1
    conversation.refresh_from_db()
    assert conversation.lead_id == existing.id


@pytest.mark.parametrize('source_id', ['', 'not-a-uuid', '00000000-0000-0000-0000-000000000000'])
def test_a_missing_or_unknown_source_id_is_a_400_and_saves_nothing(member, source_id):
    response = post(member, {**body(recorded(member)), 'source_id': source_id})

    assert response.status_code == 400
    assert 'source_id' in response.json()
    assert not Lead.objects.filter(workspace=member.workspace).exists()


def test_an_already_linked_conversation_is_a_409(member, make_lead):
    conversation = recorded(member)
    Conversation.objects.filter(id=conversation.id).update(lead=make_lead(member.workspace, member.event))

    response = post(member, body(conversation))

    assert response.status_code == 409
    assert response.json()['code'] == 'already_linked'
    assert Lead.objects.filter(workspace=member.workspace).count() == 1


def test_a_sales_rep_who_did_not_record_it_is_refused(member, make_member):
    rep = make_member(role='sales_rep').user
    WorkspaceMembership.objects.filter(user=rep).update(workspace=member.workspace)

    response = post(member, body(recorded(member)), user=rep)

    assert response.status_code == 403
    assert not Lead.objects.filter(workspace=member.workspace).exists()


def test_a_failed_link_creates_no_lead(member, monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError('sync failed')

    monkeypatch.setattr(lead_link, 'sync_conversation_to_lead', boom)
    conversation = recorded(member)
    # Called directly: the test client re-raises a logged 5xx on Python 3.14 (see test_create_lead).
    request = APIRequestFactory().post(f'/api/v1/{member.workspace.id}/leads/', body(conversation), format='json')
    force_authenticate(request, user=member.user)
    response = LeadListCreateView.as_view()(request, workspace_id=member.workspace.id)

    assert response.status_code == 503
    assert not Lead.objects.filter(workspace=member.workspace).exists()
    conversation.refresh_from_db()
    assert conversation.lead_id is None


def test_other_sources_are_unchanged(member):
    response = post(member, {'first_name': 'Asha', 'company': 'Acme', 'email': 'asha@example.com', 'source': 'manual'})

    assert response.status_code == 201
    assert not Conversation.objects.filter(lead_id=response.json()['id']).exists()
