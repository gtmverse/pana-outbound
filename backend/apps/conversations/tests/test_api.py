"""Read API (workspace level), list filters and speaker renaming for conversations."""
import uuid

import pytest
from rest_framework.test import APIClient

from apps.conversations.models import Conversation, ConversationSegment
from apps.events.models import Event
from apps.workspaces.models import WorkspaceMembership

pytestmark = pytest.mark.django_db


def url(member, conversation=None, suffix=''):
    base = f'/api/v1/{member.workspace.id}/conversations/'
    return f'{base}{conversation.id}/{suffix}' if conversation else base


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def conversation(member):
    conversation = Conversation.objects.create(
        event=member.event, created_by=member.user, status=Conversation.Status.READY,
        speaker_names={'A': 'Me', 'B': 'Person 1'},
        analysis={'summary': 'Asked about badges.', 'interest_level': {'level': 'warm', 'reason': 'Maybe later'}},
    )
    for order, label, name, text in [(0, 'A', 'Me', 'Hello'), (1, 'B', 'Person 1', 'Hi'), (2, 'A', 'Me', 'Badges?')]:
        ConversationSegment.objects.create(
            conversation=conversation, order=order, speaker_label=label, speaker=name, text=text,
        )
    return conversation


def test_list_returns_this_workspaces_conversations_with_and_without_event(member, make_member, conversation):
    other = make_member()
    Conversation.objects.create(event=other.event, created_by=other.user)
    second_event = Event.objects.create(workspace=member.workspace, name='Second Expo', owner=member.user)
    in_second_event = Conversation.objects.create(event=second_event, created_by=member.user)
    no_event = Conversation.objects.create(workspace=member.workspace, created_by=member.user)

    response = client_for(member.user).get(url(member))

    assert response.status_code == 200
    rows = {row['id']: row for row in response.json()['results']}
    assert set(rows) == {str(conversation.id), str(in_second_event.id), str(no_event.id)}
    row = rows[str(conversation.id)]
    assert row['summary'] == 'Asked about badges.'
    assert row['interest_level'] == 'warm'
    assert (row['workspace'], row['event'], row['event_name']) == (str(member.workspace.id), str(member.event.id), 'Voice Expo')
    assert 'segments' not in row
    assert (rows[str(no_event.id)]['event'], rows[str(no_event.id)]['event_name']) == (None, None)


def test_list_without_a_lead_and_lead_fields(member, make_lead, conversation):
    lead = make_lead(member.workspace, member.event)
    linked = Conversation.objects.create(event=member.event, lead=lead, created_by=member.user, title='Demo next week')

    rows = client_for(member.user).get(url(member)).json()['results']
    by_id = {row['id']: row for row in rows}
    assert (by_id[str(linked.id)]['lead_name'], by_id[str(linked.id)]['lead_company']) == ('Booth Visitor', '')
    assert by_id[str(linked.id)]['title'] == 'Demo next week'
    assert (by_id[str(linked.id)]['can_link_lead'], by_id[str(conversation.id)]['can_link_lead']) == (False, True)
    assert by_id[str(conversation.id)]['lead_name'] is None

    rows = client_for(member.user).get(url(member) + '?lead=none').json()['results']
    assert [row['id'] for row in rows] == [str(conversation.id)]


@pytest.mark.parametrize('query', ['badges', 'BADGES', 'acme', 'Priya', 'pricing call'])
def test_search_covers_title_lead_name_company_and_summary(member, make_lead, conversation, query):
    lead = make_lead(member.workspace, member.event)
    lead.first_name, lead.display_name, lead.company = 'Priya', 'Priya Raman', 'Acme Expos'
    lead.save()
    match = Conversation.objects.create(event=member.event, lead=lead, created_by=member.user, title='Pricing call')
    Conversation.objects.create(event=member.event, created_by=member.user, title='Something else')

    rows = client_for(member.user).get(url(member), {'search': query}).json()['results']

    expected = {str(match.id)}
    if query.lower() == 'badges':
        expected = {str(conversation.id)}  # only in the first conversation's summary
    assert {row['id'] for row in rows} == expected


def test_list_names_who_it_was_with_from_the_lead_else_what_was_said(member, make_lead):
    said = Conversation.objects.create(
        workspace=member.workspace, created_by=member.user, status=Conversation.Status.READY,
        analysis={
            'summary': 'Wants badges.',
            'lead_fields': {'first_name': {'value': 'Vicky'}, 'company': {'value': 'Mathiverse'}},
            'contact_details': {'name': 'Vicky K', 'company': 'Mathi'},
        },
    )
    contact_only = Conversation.objects.create(
        workspace=member.workspace, created_by=member.user,
        analysis={'contact_details': {'name': 'Arun', 'company': None}},
    )
    nothing = Conversation.objects.create(workspace=member.workspace, created_by=member.user)
    lead = make_lead(member.workspace, member.event)
    lead.company = 'Acme Expos'
    lead.save()
    linked = Conversation.objects.create(
        workspace=member.workspace, created_by=member.user, lead=lead,
        analysis={'contact_details': {'name': 'Someone else', 'company': 'Other'}},
    )

    rows = {row['id']: row for row in client_for(member.user).get(url(member)).json()['results']}

    pick = lambda c: (rows[str(c.id)]['contact_name'], rows[str(c.id)]['contact_company'])
    assert pick(said) == ('Vicky', 'Mathiverse')  # lead_fields win over contact_details
    assert pick(contact_only) == ('Arun', '')
    assert pick(nothing) == ('', '')
    assert pick(linked) == ('Booth Visitor', 'Acme Expos')  # a linked lead wins over what was said

    found = client_for(member.user).get(url(member), {'search': 'mathi'}).json()['results']
    assert [row['id'] for row in found] == [str(said.id)]


def test_list_is_paged_newest_first(member):
    for _ in range(25):
        Conversation.objects.create(event=member.event, created_by=member.user)
    first = client_for(member.user).get(url(member)).json()
    assert (first['count'], len(first['results'])) == (25, 20)
    assert first['next']
    second = client_for(member.user).get(first['next']).json()
    assert len(second['results']) == 5
    started = [row['started_at'] for row in first['results'] + second['results']]
    assert started == sorted(started, reverse=True)


def test_detail_includes_segments_and_analysis(member, conversation):
    response = client_for(member.user).get(url(member, conversation))
    assert response.status_code == 200
    body = response.json()
    assert body['status'] == 'ready'
    assert body['analysis']['summary'] == 'Asked about badges.'
    assert [(s['order'], s['speaker'], s['text']) for s in body['segments']] == [
        (0, 'Me', 'Hello'), (1, 'Person 1', 'Hi'), (2, 'Me', 'Badges?'),
    ]


def test_patch_swaps_speakers_and_reapplies_to_segments(member, conversation):
    response = client_for(member.user).patch(
        url(member, conversation, 'speakers/'),
        {'speaker_names': {'A': 'Person 1', 'B': 'Me'}},
        format='json',
    )
    assert response.status_code == 200
    assert response.json()['speaker_names'] == {'A': 'Person 1', 'B': 'Me'}
    assert list(conversation.segments.order_by('order').values_list('speaker', flat=True)) == [
        'Person 1', 'Me', 'Person 1',
    ]


def test_patch_renames_one_speaker(member, conversation):
    response = client_for(member.user).patch(
        url(member, conversation, 'speakers/'), {'speaker_names': {'B': 'Priya (Acme)'}}, format='json',
    )
    assert response.status_code == 200
    conversation.refresh_from_db()
    assert conversation.speaker_names == {'A': 'Me', 'B': 'Priya (Acme)'}
    assert conversation.segments.get(order=1).speaker == 'Priya (Acme)'


@pytest.mark.parametrize('body', [
    {'speaker_names': {'C': 'Someone'}},
    {'speaker_names': {'B': 'Me'}},
    {'speaker_names': {}},
    {},
])
def test_patch_rejects_bad_names(member, conversation, body):
    response = client_for(member.user).patch(url(member, conversation, 'speakers/'), body, format='json')
    assert response.status_code == 400
    conversation.refresh_from_db()
    assert conversation.speaker_names == {'A': 'Me', 'B': 'Person 1'}


def test_patch_waits_for_processing_to_finish(member, conversation):
    Conversation.objects.filter(id=conversation.id).update(status=Conversation.Status.PROCESSING)
    response = client_for(member.user).patch(
        url(member, conversation, 'speakers/'), {'speaker_names': {'A': 'Person 1', 'B': 'Me'}}, format='json',
    )
    assert response.status_code == 409


def test_non_member_and_viewer_are_refused(member, make_member, conversation):
    outsider = make_member().user
    assert client_for(outsider).get(url(member)).status_code == 403

    viewer = make_member(role='viewer').user
    WorkspaceMembership.objects.filter(user=viewer).update(workspace=member.workspace)
    assert client_for(viewer).get(url(member)).status_code == 403
    assert client_for(viewer).patch(
        url(member, conversation, 'speakers/'), {'speaker_names': {'B': 'X'}}, format='json',
    ).status_code == 403


def test_another_workspaces_conversation_is_not_found(member, make_member, conversation):
    other = make_member()
    theirs = Conversation.objects.create(event=other.event, created_by=other.user, status=Conversation.Status.READY)
    client = client_for(member.user)
    assert client.get(url(member, theirs)).status_code == 404
    assert client.patch(url(member, theirs, 'speakers/'), {'speaker_names': {'A': 'X'}}, format='json').status_code == 404
    # ...and their workspace URL is closed to this member.
    assert client.get(url(other)).status_code == 403


def test_recorder_discards_a_finished_conversation(member, conversation):
    response = client_for(member.user).delete(url(member, conversation))

    assert response.status_code == 204
    assert not Conversation.objects.filter(id=conversation.id).exists()
    assert not ConversationSegment.objects.filter(conversation_id=conversation.id).exists()


def test_discard_waits_for_the_recording_to_stop(member, conversation):
    Conversation.objects.filter(id=conversation.id).update(status=Conversation.Status.LIVE)
    response = client_for(member.user).delete(url(member, conversation))
    assert response.status_code == 409
    assert response.json()['code'] == 'live'
    assert Conversation.objects.filter(id=conversation.id).exists()


def test_an_abandoned_live_recording_can_be_discarded(member, conversation):
    # No socket has touched it for longer than LIVE_STALE_AFTER (server restarted, save crashed).
    from django.utils import timezone

    from apps.conversations.services.sessions import LIVE_STALE_AFTER

    Conversation.objects.filter(id=conversation.id).update(
        status=Conversation.Status.LIVE, updated_at=timezone.now() - LIVE_STALE_AFTER * 2,
    )
    assert client_for(member.user).delete(url(member, conversation)).status_code == 204
    assert not Conversation.objects.filter(id=conversation.id).exists()


def test_a_recording_still_processing_can_be_discarded(member, conversation):
    Conversation.objects.filter(id=conversation.id).update(status=Conversation.Status.PROCESSING)

    assert client_for(member.user).delete(url(member, conversation)).status_code == 204
    assert not Conversation.objects.filter(id=conversation.id).exists()


def test_only_the_recorder_admin_or_event_manager_may_discard(member, make_member, conversation):
    rep = make_member(role='sales_rep').user
    WorkspaceMembership.objects.filter(user=rep).update(workspace=member.workspace)
    assert client_for(rep).delete(url(member, conversation)).status_code == 403

    other = make_member()
    assert client_for(other.user).delete(url(member, conversation)).status_code == 403  # not a member here
    assert Conversation.objects.filter(id=conversation.id).exists()

    manager = make_member(role='event_manager').user
    WorkspaceMembership.objects.filter(user=manager).update(workspace=member.workspace)
    assert client_for(manager).delete(url(member, conversation)).status_code == 204


def test_a_sales_rep_discards_their_own_recording(member, make_member):
    rep = make_member(role='sales_rep').user
    WorkspaceMembership.objects.filter(user=rep).update(workspace=member.workspace)
    own = Conversation.objects.create(workspace=member.workspace, created_by=rep, status=Conversation.Status.READY)

    assert client_for(rep).delete(url(member, own)).status_code == 204


def test_voice_note_and_conversation_urls_are_per_workspace():
    from django.urls import Resolver404, resolve

    from apps.conversations.api import views

    ws, ev, conv = (str(uuid.uuid4()) for _ in range(3))
    upload = resolve(f'/api/v1/{ws}/voice-notes/upload/')
    assert (upload.func.view_class, upload.url_name) == (views.VoiceNoteUploadView, 'workspace-voice-note-upload')
    assert {str(v) for v in upload.kwargs.values()} == {ws}

    for path, view in [
        (f'/api/v1/{ws}/conversations/', views.ConversationListView),
        (f'/api/v1/{ws}/conversations/{conv}/', views.ConversationDetailView),
        (f'/api/v1/{ws}/conversations/{conv}/speakers/', views.ConversationSpeakersView),
        (f'/api/v1/{ws}/conversations/{conv}/lead/', views.ConversationLeadView),
    ]:
        assert resolve(path).func.view_class is view

    for suffix in ('', f'{conv}/', f'{conv}/speakers/', f'{conv}/lead/'):
        # No match is Django's 404. (Requesting it through the test client renders the HTML 404
        # page, which the Django 4.2 test client can't copy on Python 3.14.)
        with pytest.raises(Resolver404):
            resolve(f'/api/v1/{ws}/events/{ev}/conversations/{suffix}')
