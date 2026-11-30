"""Record first, link a lead afterwards: PATCH /v1/{workspace_id}/conversations/<id>/lead/."""
import pytest
from rest_framework.test import APIClient, APIRequestFactory, force_authenticate

from apps.conversations import tasks
from apps.conversations.api.views import ConversationLeadView
from apps.conversations.models import Conversation, ConversationSegment
from apps.conversations.services import analysis, lead_link, lead_sync
from apps.conversations.tests.test_lead_sync import REPLY, crm_pushes, llm  # noqa: F401 (fixtures)
from apps.events.models import Event
from apps.leads.models.activity import LeadActivity
from apps.leads.models.note import LeadNote
from apps.workspaces.models import WorkspaceMembership

pytestmark = pytest.mark.django_db


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def recorded(member, *, event=None, status=Conversation.Status.READY, created_by=None):
    """A conversation recorded without an event (unless given), finished and analysed by default."""
    conversation = Conversation.objects.create(
        workspace=member.workspace, event=event, created_by=created_by or member.user, status=status,
        analysis=analysis.normalise_analysis(REPLY) if status == Conversation.Status.READY else {},
    )
    ConversationSegment.objects.create(conversation=conversation, order=0, speaker_label='A', speaker='Person 1',
                                       text='Hello, welcome to our booth.')
    ConversationSegment.objects.create(conversation=conversation, order=1, speaker_label='B', speaker='Person 2',
                                       text="Hi, I'm Rahul from Acme Expos.")
    return conversation


def link(member, conversation, lead, user=None):
    return client_for(user or member.user).patch(
        f'/api/v1/{member.workspace.id}/conversations/{conversation.id}/lead/', {'lead_id': str(lead.id)},
        format='json',
    )


def colleague(member, make_member, role):
    """Another user with `role` in member's workspace."""
    other = make_member(role=role)
    WorkspaceMembership.objects.filter(user=other.user).update(workspace=member.workspace)
    return other.user


# --- linking and the event ------------------------------------------------------------------

def test_linking_copies_the_leads_event_and_updates_the_lead_without_any_crm_push(
        member, make_lead, crm_pushes):
    lead = make_lead(member.workspace, member.event)
    conversation = recorded(member)
    crm_pushes.clear()  # creating the lead pushed it; only the link counts here

    response = link(member, conversation, lead)

    assert response.status_code == 200
    body = response.json()
    assert (body['lead'], body['event'], body['event_name']) == (str(lead.id), str(member.event.id), 'Voice Expo')
    assert (body['event_mismatch'], body['can_link_lead'], body['lead_name']) == (False, False, 'Booth Visitor')
    conversation.refresh_from_db()
    assert (conversation.lead_id, conversation.event_id) == (lead.id, member.event.id)
    note = LeadNote.objects.get(lead=lead)
    assert conversation.lead_note_id == note.id
    assert LeadActivity.objects.filter(id=conversation.lead_activity_id, lead=lead).exists()
    lead.refresh_from_db()
    assert lead.event_interest_level == 'hot'
    assert crm_pushes == []


def test_a_lead_without_an_event_leaves_the_conversation_without_one(member, make_lead):
    lead = make_lead(member.workspace, None)
    conversation = recorded(member)

    body = link(member, conversation, lead).json()

    assert (body['event'], body['event_mismatch']) == (None, False)
    conversation.refresh_from_db()
    assert (conversation.lead_id, conversation.event_id) == (lead.id, None)


def test_a_lead_from_another_event_keeps_the_conversations_event_and_is_flagged(member, make_lead):
    other_event = Event.objects.create(workspace=member.workspace, name='Other Expo', owner=member.user)
    lead = make_lead(member.workspace, other_event)
    conversation = recorded(member, event=member.event)

    body = link(member, conversation, lead).json()

    assert (body['event'], body['event_mismatch']) == (str(member.event.id), True)
    conversation.refresh_from_db()
    assert conversation.event_id == member.event.id


def test_a_lead_without_an_event_on_a_conversation_with_one_is_flagged(member, make_lead):
    lead = make_lead(member.workspace, None)
    conversation = recorded(member, event=member.event)

    assert link(member, conversation, lead).json()['event_mismatch'] is True


# --- link once ------------------------------------------------------------------------------

def test_a_linked_conversation_cannot_be_linked_again(member, make_lead):
    first, second = make_lead(member.workspace, member.event), make_lead(member.workspace, member.event)
    conversation = recorded(member)
    assert link(member, conversation, first).status_code == 200

    response = link(member, conversation, second)

    assert response.status_code == 409
    assert response.json()['code'] == 'already_linked'
    conversation.refresh_from_db()
    assert conversation.lead_id == first.id
    assert not LeadNote.objects.filter(lead=second).exists()


def test_after_its_lead_is_deleted_it_can_be_linked_again_and_gets_a_new_note(member, make_lead):
    first, second = make_lead(member.workspace, member.event), make_lead(member.workspace, member.event)
    conversation = recorded(member)
    link(member, conversation, first)
    conversation.refresh_from_db()
    old_note_id, old_activity_id = conversation.lead_note_id, conversation.lead_activity_id
    first.delete()
    conversation.refresh_from_db()
    assert conversation.lead_id is None and conversation.lead_note_id == old_note_id  # stale ids stay behind

    assert link(member, conversation, second).status_code == 200

    conversation.refresh_from_db()
    note = LeadNote.objects.get(lead=second)
    assert conversation.lead_note_id == note.id != old_note_id
    assert conversation.lead_activity_id not in (None, old_activity_id)


# --- not finished yet -------------------------------------------------------------------------

def test_linking_while_processing_only_stores_it_and_the_post_session_pass_updates_the_lead(
        llm, member, make_lead):
    lead = make_lead(member.workspace, member.event)
    conversation = recorded(member, status=Conversation.Status.PROCESSING)

    assert link(member, conversation, lead).status_code == 200
    conversation.refresh_from_db()
    assert (conversation.lead_id, conversation.event_id) == (lead.id, member.event.id)
    assert not LeadNote.objects.filter(lead=lead).exists()

    tasks._finish_with_analysis(conversation.id, '')

    conversation.refresh_from_db()
    assert conversation.lead_note_id == LeadNote.objects.get(lead=lead).id


def test_a_lead_linked_while_the_analysis_runs_is_still_updated(monkeypatch, member, make_lead):
    """The post-session pass reads the lead again after the analysis, not the value it started with."""
    lead = make_lead(member.workspace, member.event)
    conversation = recorded(member, status=Conversation.Status.PROCESSING)

    def llm_json_chat(*, system, user):
        Conversation.objects.filter(id=conversation.id).update(lead=lead)  # linked mid-analysis
        return dict(REPLY)

    monkeypatch.setattr(analysis, 'llm_json_chat', llm_json_chat)
    tasks._finish_with_analysis(conversation.id, '')

    conversation.refresh_from_db()
    assert conversation.lead_note_id == LeadNote.objects.get(lead=lead).id


def test_a_failed_lead_update_links_nothing(monkeypatch, member, make_lead):
    lead = make_lead(member.workspace, member.event)
    conversation = recorded(member)

    def boom(*args, **kwargs):
        raise RuntimeError('activity table locked')

    monkeypatch.setattr(lead_link, 'sync_conversation_to_lead', boom)
    # Called directly: through the test client, Django logs the 5xx with its mail-admins handler,
    # whose traceback template the Django 4.2 test client can't copy on Python 3.14.
    request = APIRequestFactory().patch(
        f'/api/v1/{member.workspace.id}/conversations/{conversation.id}/lead/', {'lead_id': str(lead.id)},
        format='json',
    )
    force_authenticate(request, user=member.user)
    response = ConversationLeadView.as_view()(
        request, workspace_id=member.workspace.id, conversation_id=conversation.id,
    )

    assert response.status_code == 503
    response.render()
    assert response.data['code'] == 'lead_update_failed'
    conversation.refresh_from_db()
    assert (conversation.lead_id, conversation.event_id) == (None, None)
    assert not LeadNote.objects.filter(lead=lead).exists()


# --- lead score without a conversation event ------------------------------------------------

@pytest.mark.parametrize('lead_has_event', [True, False])
def test_the_score_uses_the_leads_own_event(monkeypatch, member, make_lead, lead_has_event):
    lead = make_lead(member.workspace, member.event if lead_has_event else None)
    conversation = recorded(member)
    scored = []
    real = lead_sync.maybe_recompute_lead_scores_after_update

    def spy(lead_arg, changed, **kwargs):
        scored.append(kwargs['event'])
        return real(lead_arg, changed, **kwargs)

    monkeypatch.setattr(lead_sync, 'maybe_recompute_lead_scores_after_update', spy)
    assert link(member, conversation, lead).status_code == 200

    assert scored == [member.event if lead_has_event else None]
    lead.refresh_from_db()
    assert lead.ai_lead_score is not None


# --- who may link -----------------------------------------------------------------------------

@pytest.mark.parametrize('who, status', [
    ('recorder', 200), ('admin', 200), ('event_manager', 200), ('other_sales_rep', 403), ('viewer', 403),
])
def test_who_may_link(member, make_member, make_lead, who, status):
    recorder = colleague(member, make_member, 'sales_rep')
    conversation = recorded(member, created_by=recorder)
    lead = make_lead(member.workspace, member.event)
    user = {
        'recorder': recorder,
        'admin': member.user,  # conftest members are admins
        'event_manager': colleague(member, make_member, 'event_manager'),
        'other_sales_rep': colleague(member, make_member, 'sales_rep'),
        'viewer': colleague(member, make_member, 'viewer'),
    }[who]

    assert link(member, conversation, lead, user=user).status_code == status
    conversation.refresh_from_db()
    assert (conversation.lead_id == lead.id) is (status == 200)


def test_can_link_lead_follows_the_same_rule(member, make_member):
    rep = colleague(member, make_member, 'sales_rep')
    mine, theirs = recorded(member, created_by=rep), recorded(member)
    rows = client_for(rep).get(f'/api/v1/{member.workspace.id}/conversations/').json()['results']
    assert {row['id']: row['can_link_lead'] for row in rows} == {str(mine.id): True, str(theirs.id): False}


def test_a_lead_from_another_workspace_is_refused(member, make_member, make_lead):
    other = make_member()
    conversation = recorded(member)

    response = link(member, conversation, make_lead(other.workspace, other.event))

    assert response.status_code == 400
    assert 'lead_id' in response.json()
    conversation.refresh_from_db()
    assert conversation.lead_id is None


def test_another_workspaces_conversation_is_not_found_or_closed(member, make_member, make_lead):
    other = make_member()
    theirs = recorded(other)
    lead = make_lead(member.workspace, member.event)
    # Through this member's workspace URL it doesn't exist; their workspace URL is closed to them.
    assert link(member, theirs, lead).status_code == 404
    response = client_for(member.user).patch(
        f'/api/v1/{other.workspace.id}/conversations/{theirs.id}/lead/', {'lead_id': str(lead.id)}, format='json',
    )
    assert response.status_code == 403


# --- GET .../lead/?lead_id=: what linking would do, per field ----------------------------------

def preview(member, conversation, lead, user=None):
    return client_for(user or member.user).get(
        f'/api/v1/{member.workspace.id}/conversations/{conversation.id}/lead/', {'lead_id': str(lead.id)},
    )


def with_visitor(member):
    """A finished conversation in which the visitor (Person 2) gave their details."""
    visitor = {'name': 'Rahul Mehta', 'company': 'Acme Expos', 'email': 'rahul@acmeexpos.com',
               'phone': '98765 43210', 'role': 'Operations Head', 'said_by': 'Person 2'}
    said = {'confidence': 0.95, 'said_by': 'Person 2'}
    conversation = recorded(member)
    conversation.analysis = dict(
        analysis.normalise_analysis(dict(REPLY, contact_details=visitor)),
        lead_fields={'city': {'value': 'Chennai', **said}, 'industry': {'value': 'Events', 'confidence': 0.4,
                                                                      'said_by': 'Person 2'}},
    )
    conversation.save(update_fields=['analysis'])
    return conversation


def test_preview_says_what_each_field_would_get_and_writes_nothing(member, make_lead):
    lead = make_lead(member.workspace, member.event)
    Lead = type(lead)
    Lead.objects.filter(id=lead.id).update(company='Old Co', phone='+91 90000 00001')
    conversation = with_visitor(member)

    response = preview(member, conversation, lead)

    assert response.status_code == 200
    body = response.json()
    actions = {row['field']: (row['action'], row['heard']) for row in body['fields']}
    # The lead has another one: goes to the extras (a list: one conversation may add several).
    assert actions['email'] == ('add', ['rahul@acmeexpos.com'])
    assert actions['phone'] == ('add', ['+919876543210'])
    assert actions['company'] == ('keep', 'Acme Expos')  # different, the lead's own stays
    assert actions['job_title'] == ('fill', 'Operations Head')
    assert actions['city'] == ('fill', 'Chennai')
    assert actions['industry'][0] == 'skip'  # the AI was unsure
    assert actions['website'] == ('missing', None)
    assert actions['first_name'][0] == 'unchanged'
    assert body['lead']['id'] == str(lead.id)

    lead.refresh_from_db()
    assert (lead.company, lead.job_title, lead.city, lead.additional_emails) == ('Old Co', '', '', [])
    conversation.refresh_from_db()
    assert conversation.lead_id is None


def test_preview_waits_for_the_analysis(member, make_lead):
    conversation = recorded(member, status=Conversation.Status.PROCESSING)

    response = preview(member, conversation, make_lead(member.workspace, member.event))

    assert response.status_code == 409
    assert response.json()['code'] == 'processing'


def test_preview_of_a_lead_in_another_workspace_is_a_400(member, make_member, make_lead):
    other = make_member()

    response = preview(member, recorded(member), make_lead(other.workspace, other.event))

    assert response.status_code == 400


def test_preview_is_refused_to_a_sales_rep_who_did_not_record_it(member, make_member, make_lead):
    rep = colleague(member, make_member, 'sales_rep')

    response = preview(member, recorded(member), make_lead(member.workspace, member.event), user=rep)

    assert response.status_code == 403
