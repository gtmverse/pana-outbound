"""The new-lead form for a conversation: GET /v1/{workspace_id}/conversations/<id>/create-lead/."""
import pytest
from rest_framework.test import APIClient

from apps.conversations.models import Conversation
from apps.conversations.services import analysis, lead_create
from apps.conversations.tests.test_lead_sync import REPLY, VISITOR
from apps.leads.models import Lead
from apps.workspaces.models import WorkspaceMembership

pytestmark = pytest.mark.django_db


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def recorded(member, *, contact=VISITOR, created_by=None):
    return Conversation.objects.create(
        workspace=member.workspace, created_by=created_by or member.user, status=Conversation.Status.READY,
        analysis=analysis.normalise_analysis(dict(REPLY, contact_details=contact)),
    )


def url(member, conversation):
    return f'/api/v1/{member.workspace.id}/conversations/{conversation.id}/create-lead/'


def said(value, confidence=0.95):
    return {'value': value, 'confidence': confidence, 'said_by': 'Person 2'}


def with_lead_fields(member, **fields):
    """A finished conversation whose analysis has these lead_fields (the visitor is Person 2)."""
    return Conversation.objects.create(
        workspace=member.workspace, created_by=member.user, status=Conversation.Status.READY,
        analysis=dict(analysis.normalise_analysis(dict(REPLY, contact_details=VISITOR)), lead_fields=fields),
    )


def test_get_suggests_the_fields_the_visitor_said(member):
    response = client_for(member.user).get(url(member, recorded(member)))

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {*lead_create.FORM_FIELDS, 'possible_matches', 'card_fields', 'merged_fields'}
    assert body['card_fields'] is None and body['merged_fields'] is None  # no card scanned for this conversation
    assert {key: body[key] for key in ('first_name', 'last_name', 'email', 'phone', 'company', 'job_title')} == {
        'first_name': 'Rahul', 'last_name': 'Mehta', 'email': 'rahul@acmeexpos.com', 'phone': '+919876543210',
        'company': 'Acme Expos', 'job_title': 'Operations Head',
    }
    # Nothing else was said: empty values of each field's kind.
    assert (body['city'], body['interested_in'], body['employee_count'], body['additional_emails']) == ('', [], None, [])
    assert body['possible_matches'] == []


def test_get_suggests_every_lead_field_the_visitor_clearly_said(member):
    conversation = with_lead_fields(
        member, city=said('Chennai'), interested_in=said(['pricing']), employee_count=said('120'),
        industry=said('Events', confidence=0.5),  # the AI was unsure: not suggested
        website=said('acme dot com'),
    )

    body = client_for(member.user).get(url(member, conversation)).json()

    assert (body['city'], body['interested_in'], body['employee_count'], body['company_size']) == (
        'Chennai', ['pricing'], 120, 'mid_market',
    )
    assert body['website'].endswith('acme.com')
    assert body['industry'] == ''


def test_get_lists_leads_that_already_have_the_email_or_phone(member, make_lead):
    by_phone = make_lead(member.workspace, member.event)
    Lead.objects.filter(id=by_phone.id).update(phone='+91 98765 43210')
    by_email = make_lead(member.workspace, member.event)
    Lead.objects.filter(id=by_email.id).update(additional_emails=[{'value': 'rahul@acmeexpos.com', 'label': 'work'}])
    make_lead(member.workspace, member.event)  # unrelated

    matches = client_for(member.user).get(url(member, recorded(member))).json()['possible_matches']

    assert {match['id']: match['matched_on'] for match in matches} == {
        str(by_phone.id): ['phone'], str(by_email.id): ['email'],
    }


def test_the_old_create_lead_post_is_gone(member):
    """Creating goes through the lead API now: POST /leads/ with source "conversation" (test_lead_source_conversation)."""
    response = client_for(member.user).post(url(member, recorded(member)), {}, format='json')

    assert response.status_code == 405
    assert not Lead.objects.filter(workspace=member.workspace).exists()


def test_a_sales_rep_who_did_not_record_it_gets_no_form(member, make_member):
    rep = make_member(role='sales_rep').user
    WorkspaceMembership.objects.filter(user=rep).update(workspace=member.workspace)

    response = client_for(rep).get(url(member, recorded(member)))

    assert response.status_code == 403
